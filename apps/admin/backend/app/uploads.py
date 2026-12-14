"""Local music uploads always target a fixed subdirectory of a discovered drive."""

import os
import shutil
import uuid
from pathlib import Path

from fastapi import HTTPException

from .drives import DriveInfo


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
    if directory.is_symlink() or directory.resolve() != directory.parent.resolve() / directory.name:
        raise ValueError("The upload folder cannot be a link")
    if shutil.disk_usage(directory).free < size:
        raise ValueError("Not enough free space on the selected drive")

    # Exclusive creation also protects against collisions with simultaneous uploads.
    folder_fd = os.open(directory, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        try:
            fd = os.open(filename, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644, dir_fd=folder_fd)
        except FileExistsError:
            original = Path(filename)
            filename = f"{original.stem}-{uuid.uuid4().hex[:8]}{original.suffix}"
            fd = os.open(filename, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644, dir_fd=folder_fd)
        try:
            with os.fdopen(fd, "wb") as output, source.open("rb") as audio:
                shutil.copyfileobj(audio, output, length=1024 * 1024)
        except Exception:
            os.unlink(filename, dir_fd=folder_fd)
            raise
    finally:
        os.close(folder_fd)
    return directory / filename
