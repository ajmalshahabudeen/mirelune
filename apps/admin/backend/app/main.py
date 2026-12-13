"""FastAPI application for Mirelune Admin server control, drive scanning, and streaming."""

from __future__ import annotations

import logging
import mimetypes
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

import redis
from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.orm import Session

from .config import get_settings
from .db import ScanJob, Track, get_db, init_db_with_retry
from .drives import discover_mounted_drives
from .tasks import scan_drives_task

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s",
)
logger = logging.getLogger("mirelune.api")
settings = get_settings()

AUDIO_MIME_FALLBACKS = {
    ".mp3": "audio/mpeg",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".opus": "audio/opus",
    ".wma": "audio/x-ms-wma",
    ".alac": "audio/mp4",
    ".aiff": "audio/aiff",
}


class CreateScanRequest(BaseModel):
    """Request payload to enqueue a background Dramatiq drive scan."""

    drive_paths: list[str] | None = Field(
        default=None,
        description="Optional list of mounted paths under /drives or /storage. Scans all readable drives if omitted.",
    )
    include_system: bool = Field(
        default=False,
        description="When true, scans Windows OS/program directories on C: as well.",
    )


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Ensure PostgreSQL tables exist before serving requests."""
    init_db_with_retry()
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:38466",
        "http://127.0.0.1:38466",
    ],
    allow_origin_regex=r"^https?://([a-zA-Z0-9-]+\.)*kiri\.(local|localhost)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _serialize_job(job: ScanJob) -> dict[str, object]:
    """Serialize a ScanJob ORM instance."""
    return {
        "id": job.id,
        "status": job.status,
        "drives_requested": job.drives_requested,
        "drives_scanned": job.drives_scanned,
        "files_found": job.files_found,
        "tracks_indexed": job.tracks_indexed,
        "errors_skipped": job.errors_skipped,
        "error_message": job.error_message,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
    }


def _serialize_track(track: Track) -> dict[str, object]:
    """Serialize a Track ORM instance."""
    return {
        "id": track.id,
        "file_path": track.file_path,
        "drive_key": track.drive_key,
        "file_name": track.file_name,
        "extension": track.extension,
        "size_bytes": track.size_bytes,
        "title": track.title,
        "artist": track.artist,
        "album": track.album,
        "album_artist": track.album_artist,
        "genre": track.genre,
        "track_number": track.track_number,
        "duration_seconds": track.duration_seconds,
        "bitrate": track.bitrate,
        "sample_rate": track.sample_rate,
        "updated_at": track.updated_at.isoformat() if track.updated_at else None,
    }


@app.get("/health")
def health_check(db: Session = Depends(get_db)) -> JSONResponse:
    """Verify PostgreSQL (5067), Redis (6367), and mounted drive availability."""
    pg_ok = False
    pg_error: str | None = None
    try:
        db.execute(text("SELECT 1"))
        pg_ok = True
    except Exception as exc:
        pg_error = str(exc)

    redis_ok = False
    redis_error: str | None = None
    try:
        client = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=2)
        redis_ok = bool(client.ping())
    except Exception as exc:
        redis_error = str(exc)

    drives = discover_mounted_drives(settings.drives_root, settings.storage_root)
    overall_ok = pg_ok and redis_ok
    payload = {
        "ok": overall_ok,
        "service": "mirelune-fastapi",
        "port": settings.api_port,
        "postgres": {"ok": pg_ok, "port": settings.postgres_port, "error": pg_error},
        "redis": {"ok": redis_ok, "port": settings.redis_port, "error": redis_error},
        "dramatiq": {"broker": "redis", "queue": "default", "ready": redis_ok},
        "drives_connected": len([d for d in drives if d.kind == "physical_drive" and d.readable]),
    }
    return JSONResponse(
        content=payload,
        status_code=status.HTTP_200_OK if overall_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@app.get("/api/drives")
def list_drives() -> dict[str, object]:
    """List all physically connected drives and Mirelune storage mounts."""
    drives = discover_mounted_drives(settings.drives_root, settings.storage_root)
    return {
        "drives_root": settings.drives_root,
        "storage_root": settings.storage_root,
        "drives": [d.to_dict() for d in drives],
    }


@app.post("/api/scans", status_code=status.HTTP_202_ACCEPTED)
def trigger_scan(payload: CreateScanRequest, db: Session = Depends(get_db)) -> dict[str, object]:
    """Queue a Dramatiq background task to scan drives for music."""
    job_id = str(uuid.uuid4())
    requested = payload.drive_paths or []

    job = ScanJob(
        id=job_id,
        status="queued",
        drives_requested=requested,
        drives_scanned=[],
    )
    db.add(job)
    db.commit()

    scan_drives_task.send(
        job_id=job_id,
        drive_paths=payload.drive_paths,
        include_system=payload.include_system,
    )
    return {"job": _serialize_job(job)}


@app.get("/api/scans")
def list_scans(
    limit: int = Query(default=10, ge=1, le=50),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Return recent Dramatiq drive scan jobs."""
    jobs = db.scalars(
        select(ScanJob).order_by(desc(ScanJob.created_at)).limit(limit)
    ).all()
    return {"jobs": [_serialize_job(job) for job in jobs]}


@app.get("/api/scans/{job_id}")
def get_scan(job_id: str, db: Session = Depends(get_db)) -> dict[str, object]:
    """Return status and counters for a single scan job."""
    job = db.get(ScanJob, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    return {"job": _serialize_job(job)}


@app.get("/api/tracks")
def list_tracks(
    q: str | None = Query(default=None),
    drive: str | None = Query(default=None),
    ext: str | None = Query(default=None),
    sort: str | None = Query(default=None),
    order: str = Query(default="asc"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Query indexed audio tracks across connected drives."""
    stmt = select(Track)
    count_stmt = select(func.count(Track.id))

    filters = []
    if drive:
        filters.append(Track.drive_key == drive.lower())
    if ext:
        normalized_ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
        filters.append(Track.extension == normalized_ext)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        filters.append(
            or_(
                Track.title.ilike(pattern),
                Track.artist.ilike(pattern),
                Track.album.ilike(pattern),
                Track.file_name.ilike(pattern),
                Track.genre.ilike(pattern),
            )
        )

    for condition in filters:
        stmt = stmt.where(condition)
        count_stmt = count_stmt.where(condition)

    sort_map = {
        "title": Track.title,
        "artist": Track.artist,
        "album": Track.album,
        "drive": Track.drive_key,
        "duration": Track.duration_seconds,
        "size": Track.size_bytes,
        "updated": Track.updated_at,
    }
    if sort and sort in sort_map:
        col = sort_map[sort]
        order_expr = col.desc().nullslast() if order.lower() == "desc" else col.asc().nullsfirst()
        stmt = stmt.order_by(order_expr, Track.id.asc())
    else:
        stmt = stmt.order_by(Track.drive_key, Track.title)

    total = db.scalar(count_stmt) or 0
    tracks = db.scalars(stmt.offset(offset).limit(limit)).all()
    formats = [
        row[0]
        for row in db.execute(
            select(Track.extension).distinct().order_by(Track.extension)
        ).all()
        if row[0]
    ]

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "formats": formats,
        "tracks": [_serialize_track(t) for t in tracks],
    }


def _iter_file_range(file_path: Path, start: int, end: int, chunk_size: int = 64 * 1024):
    """Stream a byte range cleanly from disk."""
    with file_path.open("rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = fh.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


@app.get("/api/tracks/{track_id}/stream")
def stream_track(track_id: int, request: Request, db: Session = Depends(get_db)) -> StreamingResponse:
    """Stream an indexed track with HTTP Range support for seeking."""
    track = db.get(Track, track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    file_path = Path(track.file_path)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Audio file is unavailable on mounted drive")

    file_size = file_path.stat().st_size
    if file_size == 0:
        raise HTTPException(status_code=422, detail="Audio file is empty")

    media_type = (
        AUDIO_MIME_FALLBACKS.get(file_path.suffix.lower())
        or mimetypes.guess_type(str(file_path))[0]
        or "application/octet-stream"
    )

    range_header = request.headers.get("range")
    if range_header and range_header.startswith("bytes="):
        raw_range = range_header.removeprefix("bytes=").split(",")[0].strip()
        start_str, _, end_str = raw_range.partition("-")
        try:
            if start_str == "":
                suffix_len = int(end_str)
                start = max(0, file_size - suffix_len)
                end = file_size - 1
            else:
                start = int(start_str)
                end = int(end_str) if end_str else file_size - 1
        except ValueError as exc:
            raise HTTPException(status_code=416, detail="Invalid byte range") from exc

        if start < 0 or start >= file_size or end < start:
            raise HTTPException(status_code=416, detail="Requested range not satisfiable")
        end = min(end, file_size - 1)
        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
        }
        return StreamingResponse(
            _iter_file_range(file_path, start, end),
            status_code=status.HTTP_206_PARTIAL_CONTENT,
            media_type=media_type,
            headers=headers,
        )

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
    }
    return StreamingResponse(
        _iter_file_range(file_path, 0, file_size - 1),
        status_code=status.HTTP_200_OK,
        media_type=media_type,
        headers=headers,
    )
