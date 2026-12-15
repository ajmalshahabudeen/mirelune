"""Exercise the deletion service with isolated files, SQLite and a fake object store."""

import re
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db import Base, DeletedTrack, DisabledTrackFolder, Track, TrackDeletionGrant
from app.deletions import DeleteSongs, SelectedTrack, delete_songs


class DeletionTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        tables = (Track, DisabledTrackFolder, DeletedTrack, TrackDeletionGrant)
        Base.metadata.create_all(engine, tables=[table.__table__ for table in tables])
        self.db = self.enterContext(Session(engine, expire_on_commit=False))
        self.db.connection().connection.driver_connection.create_function(
            "regexp_replace", 3, lambda value, pattern, replacement: re.sub(pattern, replacement, value),
        )
        self.base = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.drive = self.base / "music"
        self.drive.mkdir()
        mounted = SimpleNamespace(key="d", mount_path=str(self.drive), readable=True, writable=True)
        self.enterContext(patch("app.deletions.discover_mounted_drives", return_value=[mounted]))
        self.publish = self.enterContext(patch("app.deletions.publish_event"))
        self.code = "624153"
        self.db.add(TrackDeletionGrant(
            digest=sha256(self.code.encode()).hexdigest(),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        ))
        self.db.commit()

    def index(self, path):
        path.write_bytes(b"audio")
        track = Track(
            drive_key="d", file_name=path.name, file_path=str(path), extension=".mp3",
            title=path.stem, duration_seconds=128.5, mtime_ns=path.stat().st_mtime_ns,
            size_bytes=path.stat().st_size,
        )
        self.db.add(track)
        self.db.commit()
        return SelectedTrack(id=track.id, file_path=str(path))

    def delete(self, *songs, code=None):
        return delete_songs(DeleteSongs(code=code or self.code, tracks=list(songs)), self.db)

    def test_only_permutations_of_one_to_six_are_valid(self):
        song = self.index(self.drive / "Sample.mp3")
        for code in ("112345", "123457", "123450", "12a456", "12345", "1234567", "abc123abc123"):
            with self.subTest(code=code), self.assertRaises(ValidationError):
                self.delete(song, code=code)
        self.assertEqual(self.delete(song)["deleted_ids"], [song.id])

    def test_three_wrong_guesses_expire_the_code(self):
        song = self.index(self.drive / "Sample.mp3")
        for code in ("123456", "654321", "462513", self.code):
            with self.assertRaises(HTTPException) as denied:
                self.delete(song, code=code)
            self.assertEqual(denied.exception.status_code, 403)
        self.assertTrue(Path(song.file_path).exists())
        self.assertEqual(self.db.scalars(select(TrackDeletionGrant)).all(), [])

    def test_one_use_grant_and_exact_history_for_successes_only(self):
        good = self.index(self.drive / "Waves.mp3")
        changed = self.index(self.drive / "Other.mp3")
        Path(changed.file_path).write_bytes(b"replaced")
        with self.assertRaises(HTTPException) as denied:
            self.delete(good, code="123456")
        self.assertEqual(denied.exception.status_code, 403)
        self.assertTrue(Path(good.file_path).exists())
        result = self.delete(changed, good, good)
        self.assertEqual(result["deleted_ids"], [good.id])
        self.assertEqual([error["id"] for error in result["errors"]], [changed.id])
        self.assertFalse(Path(good.file_path).exists())
        self.assertTrue(Path(changed.file_path).exists())
        self.assertEqual(self.db.scalars(select(Track.id)).all(), [changed.id])
        history = self.db.scalars(select(DeletedTrack)).one()
        self.assertEqual(history.track_id, good.id)
        self.assertEqual(history.title, "Waves")
        self.assertEqual(history.duration_seconds, 128.5)
        self.assertEqual(history.file_path, good.file_path)
        self.assertIsNotNone(history.deleted_at)
        self.publish.assert_called_once()
        with self.assertRaises(HTTPException):
            self.delete(changed)

    def test_paths_must_match_the_index_and_current_drive(self):
        outside = self.index(self.base / "Elsewhere.mp3")
        inside = self.index(self.drive / "Song.mp3")
        stale = SelectedTrack(id=inside.id, file_path=outside.file_path)
        result = self.delete(outside, stale)
        self.assertEqual(len(result["errors"]), 2)
        self.assertTrue(Path(outside.file_path).exists())
        self.assertTrue(Path(inside.file_path).exists())
        self.assertEqual(self.db.scalars(select(DeletedTrack)).all(), [])
        self.publish.assert_not_called()

    def test_cloud_verifies_prefix_and_deletes_only_the_checked_object(self):
        config = SimpleNamespace(is_active=True, bucket="music", key_prefix="tracks/")
        self.enterContext(patch("app.deletions.get_effective_s3_config", return_value=config))
        client = self.enterContext(patch("app.deletions.create_s3_client")).return_value
        client.head_object.return_value = {"ContentLength": 42, "ETag": "version"}
        items = []
        for key in ("tracks/Ok.mp3", "elsewhere/No.mp3", "tracks/Changed.mp3"):
            track = Track(
                storage_backend="s3", drive_key="s3", s3_bucket="music", s3_key=key,
                file_name=Path(key).name, file_path=f"s3://music/{key}", extension=".mp3",
                title=Path(key).stem, size_bytes=42 if "Changed" not in key else 12,
            )
            self.db.add(track)
            self.db.commit()
            items.append(SelectedTrack(id=track.id, file_path=track.file_path))
        result = self.delete(*items)
        self.assertEqual(result["deleted_ids"], [items[0].id])
        client.delete_object.assert_called_once_with(Bucket="music", Key="tracks/Ok.mp3", IfMatch="version")
        self.assertEqual(self.db.scalars(select(DeletedTrack.title)).all(), ["Ok"])
