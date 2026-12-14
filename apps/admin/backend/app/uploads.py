"""Shared storage and indexing for mobile uploads and downloaded audio."""

import logging
import os
import shutil
import time
import uuid
from contextlib import contextmanager
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .config import get_settings
from .db import Track
from .drives import DriveInfo
from .s3_storage import (
    EffectiveS3Config, build_unique_s3_key, create_s3_client, delete_s3_object,
    resolve_audio_mime, upload_file_to_s3,
)
from .scanner import extract_audio_tags


def local_upload_directory(key: str, drives: list[DriveInfo]) -> Path:
    drive = next((item for item in drives if item.key == key and item.kind != "s3_bucket"), None)
    if drive is None:
        raise HTTPException(400, "The selected drive is no longer available")
    directory = drive.upload_path
    if not directory:
        raise HTTPException(403, "The selected drive is not writable")
    return Path(directory)


def save_local_audio(directory: Path, source: Path, filename: str, size: int) -> Path:
    """Reserve a new filename and clean up partial copies on write failure."""
    if not filename or Path(filename).name != filename or "\\" in filename:
        raise ValueError("Invalid audio filename")
    directory.mkdir(exist_ok=True)
    if directory.is_symlink() or directory.resolve() != directory.absolute():
        raise ValueError("The upload folder cannot be a link")
    if shutil.disk_usage(directory).free < size:
        raise ValueError("Not enough free space on the selected drive")

    # Exclusive creation also protects against collisions with simultaneous uploads.
    folder_fd = None if os.name == "nt" else os.open(
        directory, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
    )

    def reserve(name: str) -> int:
        if folder_fd is None:
            return os.open(directory / name, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_BINARY)
        return os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644, dir_fd=folder_fd)

    try:
        try:
            fd = reserve(filename)
        except FileExistsError:
            original = Path(filename)
            filename = f"{original.stem}-{uuid.uuid4().hex[:8]}{original.suffix}"
            fd = reserve(filename)
        try:
            with os.fdopen(fd, "wb") as output, source.open("rb") as audio:
                shutil.copyfileobj(audio, output, length=1024 * 1024)
        except Exception:
            if folder_fd is None:
                (directory / filename).unlink(missing_ok=True)
            else:
                os.unlink(filename, dir_fd=folder_fd)
            raise
    finally:
        if folder_fd is not None:
            os.close(folder_fd)
    return directory / filename


@contextmanager
def store_audio(
    db: Session, source: Path, filename: str, destination: str,
    directory: Path | None, cfg: EffectiveS3Config | None,
    *, content_type: str | None = None, s3_client=None,
) -> Iterator[Track]:
    """Commit the track and any caller changes together, undoing failed saves."""
    settings = get_settings()
    size = source.stat().st_size
    ext = Path(filename).suffix.lower()
    if ext not in settings.audio_extensions or not 0 < size <= settings.upload_max_size_mb * 1024**2:
        raise ValueError("Invalid audio format or file size")
    parsed = extract_audio_tags(source, fallback_title=Path(filename).stem)
    if parsed.duration_seconds is None and parsed.sample_rate is None:
        raise ValueError("Could not read audio data in this file")
    mime = resolve_audio_mime(filename, content_type)
    local_path = s3_key = None
    try:
        if cfg:
            key = build_unique_s3_key(s3_client or create_s3_client(cfg), cfg, filename)
            upload_file_to_s3(cfg, source, key, mime)
            s3_key = key
            file_uri = f"s3://{cfg.bucket}/{key}"
            modified_ns = time.time_ns()
        elif directory:
            local_path = save_local_audio(directory, source, filename, size)
            file_uri = str(local_path)
            modified_ns = local_path.stat().st_mtime_ns
        else:
            raise ValueError("No storage destination available")

        now = datetime.now(timezone.utc)
        row = {
            **asdict(parsed), "file_path": file_uri, "storage_backend": "s3" if cfg else "local",
            "drive_key": destination, "s3_bucket": cfg.bucket if cfg else None, "s3_key": s3_key,
            "content_type": mime, "file_name": filename, "extension": ext, "size_bytes": size,
            "mtime_ns": modified_ns, "discovered_at": now, "updated_at": now,
        }
        stmt = insert(Track).values(row)
        upsert = stmt.on_conflict_do_update(
            index_elements=[Track.file_path],
            set_={k: stmt.excluded[k] for k in row if k not in ("file_path", "discovered_at")},
        ).returning(Track)
        yield db.scalars(upsert).one()
        db.commit()
    except BaseException:
        db.rollback()
        if local_path is not None:
            local_path.unlink(missing_ok=True)
        if cfg and s3_key:
            try:
                delete_s3_object(cfg, cfg.bucket, s3_key)
            except Exception:
                logging.exception("Could not remove unindexed audio from S3")
        raise
