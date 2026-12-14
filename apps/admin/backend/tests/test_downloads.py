"""Downloader tests use generated audio, disposable directories and temporary SQL tables."""

import json
import subprocess
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

from app.db import DisabledTrackFolder, DownloadSetting, MusicDownload, Track, engine
from app.download_routes import Selection, confirm, download_settings, history
from app.downloads import DOWNLOAD_FOLDER, run_download
from app.drives import DriveInfo
from app.youtube import DownloadError, analyze, youtube_url


VIDEO = "YE7VzlLtp-4"
SECOND = "abcdefghi_-"
LINK = f"https://www.youtube.com/watch?v={VIDEO}"
SONGS = [
    {"id": VIDEO, "title": "Test / Music", "artist": "Demo"},
    {"id": SECOND, "title": "Second", "artist": None},
]


class LinkTests(unittest.TestCase):
    def test_canonical_inputs(self):
        for link in (LINK, f"https://youtu.be/{VIDEO}?si=1", f"https://youtube.com/shorts/{VIDEO}",
                     f"https://music.youtube.com/watch?v={VIDEO}&t=5"):
            self.assertEqual(youtube_url(link), LINK)
        self.assertEqual(youtube_url(LINK + "&list=PL1234&index=4"),
                         "https://www.youtube.com/playlist?list=PL1234")

    def test_reject_untrusted_or_non_song_inputs(self):
        for link in ("file:///etc/hosts", "https://127.0.0.1/watch?v=" + VIDEO,
                     "https://youtube.com@example.org/watch?v=" + VIDEO,
                     "https://youtube.com/redirect?list=PL123", LINK + "%0a",
                     "https://youtu.be/not-an-id", "https://youtube.com/playlist?list=../"):
            with self.subTest(link=link), self.assertRaises(DownloadError):
                youtube_url(link)

    @patch("app.youtube.YoutubeDL")
    def test_analyzes_without_downloading_and_filters_unavailable_entries(self, ydl):
        extract = ydl.return_value.__enter__.return_value.extract_info
        extract.return_value = SONGS[0]
        self.assertEqual(analyze(LINK)["kind"], "single")
        extract.assert_called_once_with(LINK, download=False)
        extract.return_value = {
            "entries": [*SONGS, None, SONGS[0], {"id": "xxxxxxxxxxx", "availability": "private"}],
        }
        result = analyze("https://music.youtube.com/playlist?list=PL123")
        self.assertEqual(result["kind"], "playlist")
        self.assertEqual([item["id"] for item in result["songs"]], [VIDEO, SECOND])
        self.assertEqual(result["skipped"], 3)


class DownloadTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.drive = self.root / "drives" / "c"
        self.drive.mkdir(parents=True)
        self.enterContext(patch("app.downloads.get_settings", return_value=SimpleNamespace(
            drives_root=str(self.drive.parent), storage_root=str(self.root / "storage"),
        )))
        self.enterContext(patch("app.downloads.append_s3_drive_info"))
        self.enterContext(patch("app.download_routes.publish_event"))
        self.events = self.enterContext(patch("app.downloads.publish_event"))
        self.send = self.enterContext(patch("app.download_routes.download_song_task.send"))
        self.cache = self.enterContext(patch("app.download_routes.cache"))
        self.cache.get.return_value = json.dumps(SONGS)
        connection = self.enterContext(engine.connect())
        tx = connection.begin()
        self.addCleanup(tx.rollback)
        connection.execute(text("SET LOCAL search_path TO pg_temp"))
        for model in (Track, MusicDownload, DownloadSetting, DisabledTrackFolder):
            ddl = str(CreateTable(model.__table__).compile(engine))
            connection.execute(text(ddl.replace("CREATE TABLE", "CREATE TEMP TABLE", 1)))
        connection.execute(text("CREATE UNIQUE INDEX track_paths ON tracks (file_path)"))
        self.db = self.enterContext(Session(
            bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False,
        ))
        self.enterContext(patch("app.downloads.SessionLocal", return_value=nullcontext(self.db)))
        self.extract = self.enterContext(patch("app.youtube.YoutubeDL")).return_value.__enter__.return_value.extract_info
        self.extract.side_effect = self.fake_song

    def fake_song(self, url, download):
        from app.youtube import YoutubeDL
        self.assertTrue(download)
        opts = YoutubeDL.call_args.args[0]
        self.tmp = Path(opts["outtmpl"]).parent
        (self.tmp / "audio.part").write_bytes(b"leftover")
        report = opts["progress_hooks"][0]
        report({"status": "downloading", "downloaded_bytes": 51, "total_bytes": 100})
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=d=1",
                        str(self.tmp / "audio.m4a")], check=True)
        report({"status": "finished"})
        return next(song for song in SONGS if song["id"] == url.split("=")[-1])

    def queue(self, *ids):
        return confirm(Selection(preview_id="a" * 32, video_ids=list(ids)), self.db)["jobs"]

    def test_selection_pins_destination_and_success_is_indexed_once(self):
        settings = download_settings(self.db)
        self.assertEqual(settings["destination"], "c")
        self.assertEqual(Path(settings["locations"][0]["path"]), self.drive / DOWNLOAD_FOLDER)
        job, = self.queue(VIDEO, VIDEO)
        self.send.assert_called_once_with(job["id"])
        self.db.add(DownloadSetting(id="default", destination="s3"))
        self.db.commit()
        run_download(job["id"])
        run_download(job["id"])
        self.assertFalse(self.tmp.exists())
        self.assertEqual(self.extract.call_count, 1)
        done, = history(50, self.db)["jobs"]
        self.assertEqual(done["status"], "completed", done)
        track = self.db.get(Track, done["track_id"])
        self.assertEqual(Path(track.file_path).parent, self.drive / DOWNLOAD_FOLDER)
        self.assertTrue(Path(track.file_path).is_file())
        self.assertEqual((track.title, track.artist), ("Test / Music", "Demo"))
        self.assertEqual(
            [call.kwargs["data"]["progress"] for call in self.events.call_args_list
             if call.args[0] == "download.progress"], [0, 47, 94, 98, 100],
        )
        self.db.add(DisabledTrackFolder(path=str(Path(track.file_path).parent)))
        self.db.commit()
        self.assertEqual(history(50, self.db)["jobs"], [])

    def test_select_all_and_partial_failure(self):
        jobs = self.queue(SECOND, VIDEO)
        self.assertEqual(len(jobs), 2)
        self.assertEqual(self.send.call_count, 2)
        def broken(url, download):
            self.fake_song(url, download)
            raise DownloadError("Unavailable")
        self.extract.side_effect = broken
        with self.assertLogs("mirelune.downloads", level="ERROR"):
            run_download(jobs[0]["id"])
        self.assertFalse(self.tmp.exists())
        self.assertEqual(self.db.get(MusicDownload, jobs[0]["id"]).error, "Unavailable")
        self.assertFalse(self.db.scalars(select(Track)).all())
        self.extract.side_effect = self.fake_song
        run_download(jobs[1]["id"])
        self.assertEqual(self.db.get(MusicDownload, jobs[1]["id"]).status, "completed")

    def test_reject_forged_selection_expired_preview_and_missing_or_linked_drive(self):
        with self.assertRaises(HTTPException):
            self.queue("xxxxxxxxxxx")
        self.cache.getdel.return_value = None
        with self.assertRaises(HTTPException):
            self.queue(VIDEO)
        self.cache.getdel.return_value = "ok"
        (self.drive / "merlune").symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(HTTPException):
            self.queue(VIDEO)
        self.db.add(DownloadSetting(id="default", destination="unavailable"))
        self.db.commit()
        with self.assertRaises(HTTPException):
            self.queue(VIDEO)
        self.send.assert_not_called()

    def test_s3_destination_and_rollback_cleanup(self):
        self.db.add(DownloadSetting(id="default", destination="s3"))
        self.db.commit()
        drive = DriveInfo("s3", "Cloud", "s3://demo/music", "s3_bucket", True, True, 0, 0, 0)
        self.enterContext(patch("app.downloads.append_s3_drive_info",
                                side_effect=lambda drives, db: drives.append(drive)))
        self.enterContext(patch("app.downloads.get_effective_s3_config",
                                return_value=SimpleNamespace(is_active=True, bucket="demo")))
        self.enterContext(patch("app.uploads.create_s3_client"))
        self.enterContext(patch("app.uploads.build_unique_s3_key", return_value="music/test.m4a"))
        upload = self.enterContext(patch("app.uploads.upload_file_to_s3"))
        remove = self.enterContext(patch("app.uploads.delete_s3_object"))
        first, second = self.queue(VIDEO, SECOND)
        run_download(first["id"])
        upload.assert_called_once()
        self.assertFalse(self.tmp.exists())
        track = self.db.scalars(select(Track)).one()
        self.assertEqual(track.file_path, "s3://demo/music/test.m4a")
        self.assertFalse((self.drive / DOWNLOAD_FOLDER).exists())
        with patch.object(self.db, "scalars", side_effect=RuntimeError("Index offline")), \
                self.assertLogs("mirelune.downloads", level="ERROR"):
            run_download(second["id"])
        self.assertEqual(self.db.get(MusicDownload, second["id"]).status, "failed")
        remove.assert_called_once()
        self.assertFalse(self.tmp.exists())


if __name__ == "__main__":
    unittest.main()
