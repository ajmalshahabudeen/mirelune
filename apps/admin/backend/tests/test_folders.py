"""Run with a PostgreSQL connection. All test data lives in session-local tables."""

import asyncio
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

from app.db import DeletedTrack, DisabledTrackFolder, Track, TrackDeletionGrant, engine
from app.deletions import DeleteSongs, SelectedTrack, delete_songs
from app.drives import discover_mounted_drives
from app.main import list_tracks, stream_track


class FolderTests(unittest.TestCase):
    def setUp(self):
        connection = self.enterContext(engine.connect())
        self.addCleanup(connection.begin().rollback)
        connection.execute(text("SET LOCAL search_path TO pg_temp"))
        for model in (Track, DisabledTrackFolder, DeletedTrack, TrackDeletionGrant):
            ddl = str(CreateTable(model.__table__).compile(engine))
            connection.execute(text(ddl.replace("CREATE TABLE", "CREATE TEMP TABLE", 1)))
        self.db = self.enterContext(Session(
            bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False,
        ))

    def add(self, path, storage="local"):
        track = Track(
            file_path=path, storage_backend=storage, drive_key="e" if storage == "local" else "s3",
            file_name=Path(path).name, title=Path(path).stem, extension=Path(path).suffix,
        )
        self.db.add(track)
        self.db.flush()
        return track.id

    def catalog(self, **params):
        args = dict(q=None, drive=None, ext=None, backend=None, sort="title", order="asc",
                    limit=50, offset=0, include_hidden_ids=True)
        return list_tracks(**{**args, **params}, db=self.db)

    def test_exact_parent_filtering_before_search_counts_and_pagination(self):
        folder = "/drives/e/Music 100%_Mix"
        cloud = "s3://my-bucket/music"
        hidden = self.add(folder + "/A.mp3")
        child = self.add(folder + "/DJ/B.wav")
        self.add(folder + " 2/C.wav")
        self.add("s3://other/music/D.wav", "s3")
        hidden_cloud = self.add(cloud + "/E.aac", "s3")
        self.db.add_all([DisabledTrackFolder(path=folder), DisabledTrackFolder(path=cloud)])
        self.db.flush()
        added_later = self.add(folder + "/F.ogg")
        page = self.catalog(limit=1)
        self.assertEqual(page["total"], 3)
        self.assertEqual(page["tracks"][0]["id"], child)
        self.assertEqual(page["formats"], [".wav"])
        self.assertCountEqual(page["hidden_ids"], [hidden, hidden_cloud, added_later])
        self.assertEqual(self.catalog(drive="e", q="A.mp3")["total"], 0)
        self.assertEqual(self.catalog(backend="s3")["total"], 1)
        self.assertNotIn("hidden_ids", self.catalog(include_hidden_ids=False))
        self.assertEqual(self.catalog(offset=2)["tracks"][0]["title"], "D")

    def test_deletion_hides_old_stream_ids_without_exposing_history(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        path = root / "e" / "song.mp3"
        path.parent.mkdir()
        path.write_bytes(b"song")
        drives = discover_mounted_drives(str(root), str(root / "storage"))
        self.enterContext(patch("app.deletions.discover_mounted_drives", return_value=drives))
        self.enterContext(patch("app.deletions.publish_event"))
        track_id = self.add(path.as_posix())
        track = self.db.get(Track, track_id)
        track.mtime_ns, track.size_bytes = path.stat().st_mtime_ns, path.stat().st_size
        code = "123abc123abc"
        self.db.add(TrackDeletionGrant(
            digest=sha256(code.encode()).hexdigest(),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        ))
        self.db.commit()
        result = delete_songs(DeleteSongs(
            code=code, tracks=[SelectedTrack(id=track_id, file_path=path.as_posix())],
        ), self.db)
        self.assertEqual(result["deleted_ids"], [track_id])
        self.assertFalse(path.exists())
        page = self.catalog()
        self.assertEqual(page["total"], 0)
        self.assertEqual(page["hidden_ids"], [track_id])
        self.assertNotIn(path.name, str(page))
        self.assertEqual(self.db.get(DeletedTrack, track_id).file_path, path.as_posix())

    def test_hidden_stream_is_unavailable_and_existing_id_works_when_restored(self):
        with tempfile.TemporaryDirectory() as folder:
            song = Path(folder) / "demo.mp3"
            song.write_bytes(b"0123456789")
            track_id = self.add(song.as_posix())
            hidden = DisabledTrackFolder(path=song.parent.as_posix())
            self.db.add(hidden)
            self.db.flush()
            request = Request({"type": "http", "headers": [(b"range", b"bytes=2-5")]})
            with self.assertRaises(HTTPException) as error:
                stream_track(track_id, request, self.db)
            self.assertEqual(error.exception.status_code, 404)
            self.db.delete(hidden)
            self.db.flush()
            response = stream_track(track_id, request, self.db)
            self.assertEqual(response.status_code, 206)
            self.assertEqual(response.headers["content-range"], "bytes 2-5/10")

            async def read():
                return b"".join([chunk async for chunk in response.body_iterator])

            self.assertEqual(asyncio.run(read()), b"2345")


if __name__ == "__main__":
    unittest.main()
