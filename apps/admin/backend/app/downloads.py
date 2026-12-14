"""Resolve server-owned storage and execute one queued song at a time."""

import logging
import os
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from dramatiq.middleware.time_limit import TimeLimitExceeded
from sqlalchemy.orm import Session

from .config import get_settings
from .db import DownloadSetting, MusicDownload, SessionLocal
from .drives import DriveInfo, append_s3_drive_info, discover_mounted_drives
from .realtime import publish_event
from .s3_storage import get_effective_s3_config
from .uploads import store_audio
from .youtube import DownloadError, download_audio

logger = logging.getLogger("mirelune.downloads")
DOWNLOAD_FOLDER = Path("merlune", "downalods")


def locations(db: Session) -> tuple[str, list[DriveInfo]]:
    settings = get_settings()
    drives = discover_mounted_drives(settings.drives_root, settings.storage_root)
    append_s3_drive_info(drives, db)
    saved = db.get(DownloadSetting, "default")
    keys = {drive.key for drive in drives}
    default = next((key for key in ("root", "c") if key in keys), "storage")
    return saved.destination if saved else default, drives


def download_path(drive: DriveInfo) -> str | None:
    if not drive.readable or not drive.writable:
        return None
    if drive.kind == "s3_bucket":
        return drive.mount_path
    path = Path(drive.mount_path) / DOWNLOAD_FOLDER
    for part in (path.parent, path):
        if part.is_symlink() or (part.exists() and (not part.is_dir() or not os.access(part, os.W_OK))):
            return None
    return str(path)


def resolve_destination(key: str, drives: list[DriveInfo]) -> Path | None:
    drive = next((d for d in drives if d.key == key), None)
    if not drive or not (path := download_path(drive)):
        raise DownloadError("Download storage is unavailable. Check the server settings.")
    return None if drive.kind == "s3_bucket" else Path(path)


def notify(job: MusicDownload) -> None:
    publish_event("download.progress", source="worker", data={
        "id": job.id, "status": job.status, "progress": job.progress,
    })


def fail(job: MusicDownload, error: str) -> None:
    job.status = "failed"
    job.error = error
    job.finished_at = datetime.now(timezone.utc)


def run_download(job_id: str) -> None:
    with SessionLocal() as db:
        job = db.get(MusicDownload, job_id)
        if not job or job.finished_at:
            return
        last_update = 0.0

        def report(percent: int) -> None:
            nonlocal last_update
            now = time.monotonic()
            if percent < 94 and (percent <= job.progress or now - last_update < 0.5):
                return
            last_update = now
            job.progress = percent
            if percent >= 94:
                job.status = "processing" if percent == 94 else "saving"
            db.commit()
            notify(job)

        try:
            job.status = "downloading"
            job.progress = 0
            db.commit()
            notify(job)
            with tempfile.TemporaryDirectory(prefix="mirelune-download-") as tmp:
                audio, filename = download_audio(job.video_id, Path(tmp), report)
                report(98)
                # Revalidate the pinned drive after the network operation. Never fall back
                # to another disk when the administrator's choice disappears.
                db.refresh(job, with_for_update=True)
                if job.finished_at:
                    return
                settings = get_settings()
                cfg = None
                directory = None
                if job.destination == "s3":
                    cfg = get_effective_s3_config(db)
                    if not cfg.is_active:
                        raise DownloadError("S3 storage is unavailable.")
                else:
                    drives = discover_mounted_drives(settings.drives_root, settings.storage_root)
                    directory = resolve_destination(job.destination, drives)
                    directory.parent.mkdir(exist_ok=True)
                with store_audio(db, audio, filename, job.destination, directory, cfg) as track:
                    job.track_id = track.id
                    job.title, job.artist = track.title, track.artist
                    job.status, job.progress = "completed", 100
                    job.finished_at = datetime.now(timezone.utc)
                publish_event("tracks.updated", source="worker", data={"downloaded": 1})
        except (Exception, TimeLimitExceeded) as exc:
            logger.exception("Music download %s failed", job_id)
            db.rollback()
            db.refresh(job, with_for_update=True)
            if not job.finished_at:
                if isinstance(exc, DownloadError):
                    error = str(exc)
                elif job.status == "saving":
                    error = "Could not save this song. Check storage and available space."
                else:
                    error = "Could not download this song. Check availability and try again."
                fail(job, error)
                db.commit()
        notify(job)
