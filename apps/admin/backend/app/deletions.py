"""Confirmed file deletions. Clients can identify indexed tracks, never supply a path to unlink."""

from hashlib import sha256
from hmac import compare_digest
from pathlib import Path

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .config import get_settings
from .db import DeletedTrack, Track, TrackDeletionGrant, get_db, hidden_track
from .drives import discover_mounted_drives
from .realtime import publish_event
from .s3_storage import create_s3_client, get_effective_s3_config

router = APIRouter()


class SelectedTrack(BaseModel):
    id: int = Field(gt=0)
    file_path: str


class DeleteSongs(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^[1-6]{6}$")
    tracks: list[SelectedTrack] = Field(min_length=1, max_length=1000)

    @field_validator("code")
    @classmethod
    def unique_digits(cls, code: str) -> str:
        if len(set(code)) != 6:
            raise ValueError("Use each digit from 1 to 6 once.")
        return code


def consume_grant(db: Session, code: str) -> None:
    digest = sha256(code.encode()).hexdigest()
    # Lock the active grants together. Concurrent guesses share the same limit.
    active = db.scalars(select(TrackDeletionGrant).where(
        TrackDeletionGrant.expires_at > func.now(),
    ).order_by(TrackDeletionGrant.digest).with_for_update()).all()
    for grant in active:
        if compare_digest(grant.digest, digest):
            db.delete(grant)
            db.commit()
            return
    for grant in active:
        if grant.attempts_left <= 1:
            db.delete(grant)
        else:
            grant.attempts_left -= 1
    db.commit()
    raise HTTPException(403, "Invalid or expired deletion code. Check the code or get a new one from Admin.")


def remove_file(db: Session, track: Track, roots: dict[str, Path]) -> None:
    settings = get_settings()
    if Path(track.file_path).suffix.lower() not in settings.audio_extensions:
        raise ValueError("Not an indexed audio file")
    if track.storage_backend == "s3":
        cfg = get_effective_s3_config(db)
        key = track.s3_key
        if (not cfg.is_active or cfg.bucket != track.s3_bucket or not key
                or not key.startswith(cfg.key_prefix) or track.file_path != f"s3://{cfg.bucket}/{key}"):
            raise ValueError("The indexed bucket or folder is no longer active")
        client = create_s3_client(cfg)
        # A plain DELETE can report success even when the object is missing.
        info = client.head_object(Bucket=cfg.bucket, Key=key)
        if info.get("ContentLength") != track.size_bytes or not info.get("ETag"):
            raise ValueError("The object has changed. Scan cloud storage before deleting it.")
        client.delete_object(Bucket=cfg.bucket, Key=key, IfMatch=info["ETag"])
        return

    root = roots.get(track.drive_key)
    path = Path(track.file_path)
    if (track.storage_backend != "local" or root is None or not path.is_absolute()
            or not path.is_relative_to(root) or path.resolve(strict=True) != path
            or path.is_symlink() or not path.is_file()):
        raise ValueError("File is outside the current writable drive")
    info = path.stat()
    if info.st_size != track.size_bytes or info.st_mtime_ns != track.mtime_ns:
        raise ValueError("The file has changed. Scan the drive before deleting it.")
    path.unlink()


@router.post("/api/tracks/delete")
def delete_songs(payload: DeleteSongs, db: Session = Depends(get_db)):
    consume_grant(db, payload.code)
    settings = get_settings()
    roots = {
        drive.key: Path(drive.mount_path).resolve()
        for drive in discover_mounted_drives(settings.drives_root, settings.storage_root)
        if drive.readable and drive.writable
    }
    deleted: list[int] = []
    errors = []
    for track_id, path in {item.id: item.file_path for item in payload.tracks}.items():
        try:
            track = db.scalar(select(Track).where(
                Track.id == track_id, Track.file_path == path, ~hidden_track(),
            ).with_for_update())
            if track is None:
                raise ValueError("Song no longer available")
            db.add(DeletedTrack(
                track_id=track.id, title=track.title, file_path=track.file_path,
                duration_seconds=track.duration_seconds,
            ))
            db.delete(track)
            # Check the DB writes first. Roll them back if storage refuses the delete.
            db.flush()
            remove_file(db, track, roots)
            db.commit()
            deleted.append(track_id)
        except (ValueError, OSError, BotoCoreError, ClientError, SQLAlchemyError) as exc:
            db.rollback()
            reason = str(exc) if isinstance(exc, ValueError) else "Could not delete the file"
            errors.append({"id": track_id, "error": reason})
    if deleted:
        publish_event("tracks.updated", source="api", data={"deleted_ids": deleted})
    return {"deleted_ids": deleted, "errors": errors}
