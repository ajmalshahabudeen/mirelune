"""Exercise generated audio in temporary directories and session-local PostgreSQL tables."""

import io
import tempfile
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException, UploadFile
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

from app.db import Track, engine
from app.drives import UPLOAD_FOLDER, discover_mounted_drives
from app.main import upload_tracks


def sample(name="intro.wav"):
    data = io.BytesIO()
    with wave.open(data, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(8000)
        wav.writeframes(bytes(16000))
    data.seek(0)
    return UploadFile(data, filename=name)


class UploadTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.drive = root / "drives" / "e"
        self.drive.mkdir(parents=True)
        self.storage = root / "storage"
        self.storage.mkdir()
        drives = discover_mounted_drives(str(root / "drives"), str(self.storage))
        self.assertEqual([drive.key for drive in drives], ["e", "storage"])
        self.assertEqual(drives[0].to_dict()["upload_path"], str(self.drive / UPLOAD_FOLDER))
        for name, result in (("discover_mounted_drives", drives), ("publish_event", None)):
            mock = patch(f"app.main.{name}", return_value=result)
            mock.start()
            self.addCleanup(mock.stop)

        connection = engine.connect()
        self.addCleanup(connection.close)
        transaction = connection.begin()
        self.addCleanup(transaction.rollback)
        connection.execute(text("SET LOCAL search_path TO pg_temp"))
        ddl = str(CreateTable(Track.__table__).compile(engine))
        connection.execute(text(ddl.replace("CREATE TABLE", "CREATE TEMP TABLE", 1)))
        connection.execute(text("CREATE UNIQUE INDEX track_paths ON tracks (file_path)"))
        self.db = Session(bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False)
        self.addCleanup(self.db.close)

    def test_multiselect_and_collision_never_overwrite(self):
        original = self.drive / UPLOAD_FOLDER / "intro.wav"
        original.parent.mkdir()
        original.write_bytes(b"preserve this")
        result = upload_tracks([sample("../../intro.wav"), sample("second.wav")], "e", self.db)
        self.assertTrue(result["ok"], result["errors"])
        self.assertEqual(original.read_bytes(), b"preserve this")
        self.assertEqual(len(result["uploaded"]), 2)
        self.assertEqual(len(self.db.scalars(select(Track)).all()), 2)
        for track in result["uploaded"]:
            path = Path(track["file_path"])
            self.assertEqual(path.parent, original.parent)
            self.assertEqual(path.stat().st_size, track["size_bytes"])
            self.assertEqual(track["drive_key"], "e")
            self.assertEqual(track["duration_seconds"], 1)
            self.assertEqual(track["storage_backend"], "local")

    def test_partial_failure_and_retry(self):
        bad = UploadFile(io.BytesIO(b"invalid"), filename="bad.mp3")
        result = upload_tracks([bad, sample("skip.txt"), sample()], "storage", self.db)
        self.assertEqual(len(result["uploaded"]), 1)
        self.assertEqual(len(result["errors"]), 2)
        self.assertEqual(len(list((self.storage / UPLOAD_FOLDER).iterdir())), 1)
        with patch.object(self.db, "commit", side_effect=RuntimeError("Index unavailable")):
            failed = upload_tracks([sample("retry.wav")], "storage", self.db)
        self.assertFalse(failed["ok"])
        self.assertFalse((self.storage / UPLOAD_FOLDER / "retry.wav").exists())
        self.assertTrue(upload_tracks([sample("retry.wav")], "storage", self.db)["ok"])

    def test_invalid_target_low_space_and_links(self):
        with self.assertRaises(HTTPException):
            upload_tracks([sample()], "../../e", self.db)
        with patch("app.uploads.shutil.disk_usage", return_value=SimpleNamespace(free=1)):
            result = upload_tracks([sample()], "storage", self.db)
            self.assertIn("free space", result["errors"][0]["error"])
        (self.drive / UPLOAD_FOLDER).symlink_to(self.storage)
        with self.assertRaises(HTTPException):
            upload_tracks([sample()], "e", self.db)
        self.assertFalse(self.db.scalars(select(Track)).all())

    def test_s3_requires_active_configuration_and_uses_bucket(self):
        cfg = SimpleNamespace(is_active=False, bucket="demo")
        with patch("app.main.get_effective_s3_config", return_value=cfg):
            with self.assertRaises(HTTPException):
                upload_tracks([sample()], "s3", self.db)
            cfg.is_active = True
            with patch("app.main.create_s3_client"), patch(
                "app.uploads.build_unique_s3_key", return_value="music/intro.wav"
            ), patch("app.uploads.upload_file_to_s3") as send:
                result = upload_tracks([sample()], "s3", self.db)
                send.assert_called_once()
                self.assertEqual(result["uploaded"][0]["file_path"], "s3://demo/music/intro.wav")


if __name__ == "__main__":
    unittest.main()
