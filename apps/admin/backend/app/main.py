"""FastAPI application for Mirelune Admin control plane, S3 storage, realtime WS, and streaming."""

from __future__ import annotations

import logging
import mimetypes
import shutil
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator, Literal

import redis
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, desc, func, or_, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .config import get_settings
from .db import (
    DisabledTrackFolder, ScanJob, SessionLocal, StorageSetting, Track, get_db, init_db_with_retry,
)
from .drives import append_s3_drive_info, discover_mounted_drives
from .realtime import publish_event, realtime_hub
from .s3_storage import (
    AUDIO_MIME_FALLBACKS,
    EffectiveS3Config,
    build_unique_s3_key,
    create_s3_client,
    delete_s3_object,
    encrypt_secret,
    get_effective_s3_config,
    iter_boto_body,
    normalize_endpoint_url,
    normalize_key_prefix,
    resolve_audio_mime,
    sanitize_filename,
    serialize_s3_config,
    test_s3_connection,
    upload_file_to_s3,
)
from .scanner import extract_audio_tags
from .tasks import clear_scan_snapshots, scan_drives_task
from .uploads import local_upload_directory, save_local_audio

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s",
)
logger = logging.getLogger("mirelune.api")
settings = get_settings()


class CreateScanRequest(BaseModel):
    """Request payload to enqueue a background Dramatiq drive + S3 scan."""

    drive_paths: list[str] | None = Field(
        default=None,
        description="Optional list of mounted paths under /drives, /storage, or 's3'. Scans all readable mounts + active S3 if omitted.",
    )
    include_system: bool = Field(
        default=False,
        description="When true, scans Windows OS/program directories on C: as well.",
    )
    include_s3: bool = Field(
        default=True,
        description="When true, also indexes audio objects in enabled S3/R2 storage.",
    )


class PurgeIndexRequest(BaseModel):
    """Request payload to purge indexed tracks (optionally scan history) and re-index."""

    scope: Literal["all", "local", "s3"] = "all"
    clear_scan_jobs: bool = False
    reindex: bool = True


class UpdateStorageSettingsRequest(BaseModel):
    """Request payload to update S3 / Cloudflare R2 secondary storage settings."""

    enabled: bool = False
    provider_name: str = "Cloudflare R2"
    endpoint_url: str | None = None
    region: str = "auto"
    bucket: str | None = None
    access_key_id: str | None = None
    secret_access_key: str | None = None
    clear_secret: bool = False
    key_prefix: str = "music/"
    force_path_style: bool = False
    public_base_url: str | None = None


class TestStorageRequest(BaseModel):
    """Optional overrides when testing unsaved S3/R2 form credentials."""

    provider_name: str | None = None
    endpoint_url: str | None = None
    region: str | None = None
    bucket: str | None = None
    access_key_id: str | None = None
    secret_access_key: str | None = None
    key_prefix: str | None = None
    force_path_style: bool | None = None


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize PostgreSQL schema/triggers and run the realtime WebSocket hub."""
    init_db_with_retry()
    realtime_hub.start()
    try:
        yield
    finally:
        await realtime_hub.stop()


app = FastAPI(
    title=settings.app_name,
    version="0.2.0",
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
        "storage_backend": track.storage_backend or "local",
        "drive_key": track.drive_key,
        "s3_bucket": track.s3_bucket,
        "s3_key": track.s3_key,
        "content_type": track.content_type,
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


def _parse_byte_range(range_header: str | None, file_size: int) -> tuple[int, int] | None:
    """Parse an HTTP Range header (`bytes=start-end`) into inclusive byte bounds."""
    if not range_header or not range_header.startswith("bytes="):
        return None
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
    return start, min(end, file_size - 1)


def _hidden_track():
    # Scanner paths use '/' for mounted drives, local storage and s3://bucket/key.
    # Match the exact parent, so child folders and similarly named folders are independent.
    parent = func.regexp_replace(Track.file_path, "/[^/]*$", "")
    return parent.in_(select(DisabledTrackFolder.path))


def _build_hello_snapshot() -> dict[str, object]:
    """Build initial realtime snapshot pushed immediately after WebSocket connect."""
    with SessionLocal() as db:
        visible = select(func.count(Track.id)).where(~_hidden_track())
        total_tracks = int(db.scalar(visible) or 0)
        s3_tracks = int(
            db.scalar(
                visible.where(Track.storage_backend == "s3")
            )
            or 0
        )
        latest_job = db.scalars(
            select(ScanJob).order_by(desc(ScanJob.created_at)).limit(1)
        ).first()
        s3_cfg = get_effective_s3_config(db)

    return {
        "track_total": total_tracks,
        "s3_track_total": s3_tracks,
        "s3": {
            "enabled": s3_cfg.enabled,
            "configured": s3_cfg.is_configured,
            "active": s3_cfg.is_active,
            "provider_name": s3_cfg.provider_name,
            "bucket": s3_cfg.bucket,
        },
        "latest_scan": _serialize_job(latest_job) if latest_job else None,
        "realtime": realtime_hub.get_status(include_events=True),
    }


@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    client: str = Query(default="unknown"),
) -> None:
    """Native bidirectional WebSocket stream syncing Admin, FastAPI, Worker, Mobile, and Postgres."""
    info = await realtime_hub.connect(websocket, client_type=client)
    try:
        snapshot = _build_hello_snapshot()
        await realtime_hub.send_json(
            websocket,
            {
                "id": uuid.uuid4().hex[:12],
                "type": "hello",
                "source": "fastapi",
                "ts": datetime.now(timezone.utc).isoformat(),
                "data": {"client_id": info.id, **snapshot},
            },
        )
        while True:
            raw = await websocket.receive_text()
            if raw.strip().lower() == "ping":
                await realtime_hub.send_json(
                    websocket,
                    {
                        "id": uuid.uuid4().hex[:8],
                        "type": "pong",
                        "source": "fastapi",
                        "ts": datetime.now(timezone.utc).isoformat(),
                        "data": {},
                    },
                )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WebSocket session ended (%s): %s", info.id, exc)
    finally:
        await realtime_hub.disconnect(websocket)


@app.get("/api/realtime/status")
def get_realtime_status() -> dict[str, object]:
    """Return WebSocket client counts, Pub/Sub/LISTEN connection state, and recent events."""
    return realtime_hub.get_status(include_events=True)


@app.get("/health")
def health_check(db: Session = Depends(get_db)) -> JSONResponse:
    """Verify PostgreSQL (5067), Redis (6367), S3 status, WebSocket listeners, and drives."""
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
    s3_cfg = get_effective_s3_config(db)
    rt_status = realtime_hub.get_status(include_events=False)

    overall_ok = pg_ok and redis_ok
    payload = {
        "ok": overall_ok,
        "service": "mirelune-fastapi",
        "port": settings.api_port,
        "postgres": {"ok": pg_ok, "port": settings.postgres_port, "error": pg_error},
        "redis": {"ok": redis_ok, "port": settings.redis_port, "error": redis_error},
        "dramatiq": {"broker": "redis", "queue": "default", "ready": redis_ok},
        "drives_connected": len([d for d in drives if d.kind == "physical_drive" and d.readable]),
        "s3": {
            "enabled": s3_cfg.enabled,
            "configured": s3_cfg.is_configured,
            "active": s3_cfg.is_active,
            "provider_name": s3_cfg.provider_name,
            "bucket": s3_cfg.bucket,
        },
        "realtime": {
            "websocket_clients": rt_status["websocket_clients"],
            "redis_pubsub_connected": rt_status["redis_pubsub_connected"],
            "postgres_listen_connected": rt_status["postgres_listen_connected"],
        },
    }
    return JSONResponse(
        content=payload,
        status_code=status.HTTP_200_OK if overall_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@app.get("/api/drives")
def list_drives(db: Session = Depends(get_db)) -> dict[str, object]:
    """List all physically connected drives, Mirelune storage, and active S3 secondary storage."""
    drives = discover_mounted_drives(settings.drives_root, settings.storage_root)
    append_s3_drive_info(drives, db)
    return {
        "drives_root": settings.drives_root,
        "storage_root": settings.storage_root,
        "drives": [d.to_dict() for d in drives],
    }


@app.get("/api/settings/storage")
def get_storage_settings(db: Session = Depends(get_db)) -> dict[str, object]:
    """Return masked S3 / Cloudflare R2 secondary storage settings."""
    cfg = get_effective_s3_config(db)
    return {"storage": serialize_s3_config(cfg)}


@app.put("/api/settings/storage")
def update_storage_settings(
    payload: UpdateStorageSettingsRequest,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Save S3 / Cloudflare R2 secondary storage settings into PostgreSQL."""
    row = db.get(StorageSetting, "default")
    existing_cfg = get_effective_s3_config(db)

    if payload.clear_secret:
        stored_secret: str | None = None
    elif payload.secret_access_key and payload.secret_access_key.strip():
        stored_secret = encrypt_secret(payload.secret_access_key)
    elif row is not None and row.secret_access_key:
        stored_secret = row.secret_access_key
    elif existing_cfg.secret_access_key:
        stored_secret = encrypt_secret(existing_cfg.secret_access_key)
    else:
        stored_secret = None

    if row is None:
        row = StorageSetting(id="default")
        db.add(row)

    row.enabled = bool(payload.enabled)
    row.provider_name = payload.provider_name.strip() or "Cloudflare R2"
    row.endpoint_url = normalize_endpoint_url(payload.endpoint_url) or None
    row.region = (payload.region or "auto").strip() or "auto"
    row.bucket = (payload.bucket or "").strip() or None
    row.access_key_id = (payload.access_key_id or "").strip() or None
    row.secret_access_key = stored_secret
    row.key_prefix = normalize_key_prefix(payload.key_prefix)
    row.force_path_style = bool(payload.force_path_style)
    row.public_base_url = (payload.public_base_url or "").strip().rstrip("/") or None
    row.updated_at = datetime.now(timezone.utc)

    db.commit()
    cfg = get_effective_s3_config(db)
    serialized = serialize_s3_config(cfg)
    publish_event("s3.updated", source="api", data=serialized)
    return {"ok": True, "storage": serialized}


@app.post("/api/settings/storage/test")
def test_storage_settings(
    payload: TestStorageRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Test connectivity against saved or candidate S3/R2 bucket settings."""
    saved = get_effective_s3_config(db)
    candidate = EffectiveS3Config(
        enabled=True,
        provider_name=(
            payload.provider_name.strip()
            if payload and payload.provider_name is not None
            else saved.provider_name
        ),
        endpoint_url=(
            normalize_endpoint_url(payload.endpoint_url)
            if payload and payload.endpoint_url is not None
            else saved.endpoint_url
        ),
        region=(
            (payload.region or "auto").strip() or "auto"
            if payload and payload.region is not None
            else saved.region
        ),
        bucket=(
            payload.bucket.strip()
            if payload and payload.bucket is not None
            else saved.bucket
        ),
        access_key_id=(
            payload.access_key_id.strip()
            if payload and payload.access_key_id is not None
            else saved.access_key_id
        ),
        secret_access_key=(
            payload.secret_access_key.strip()
            if payload and payload.secret_access_key is not None and payload.secret_access_key.strip()
            else saved.secret_access_key
        ),
        key_prefix=(
            normalize_key_prefix(payload.key_prefix)
            if payload and payload.key_prefix is not None
            else saved.key_prefix
        ),
        force_path_style=(
            bool(payload.force_path_style)
            if payload and payload.force_path_style is not None
            else saved.force_path_style
        ),
        public_base_url=saved.public_base_url,
        source=saved.source,
    )
    result = test_s3_connection(candidate)
    return result


@app.post("/api/scans", status_code=status.HTTP_202_ACCEPTED)
def trigger_scan(payload: CreateScanRequest, db: Session = Depends(get_db)) -> dict[str, object]:
    """Queue a Dramatiq background task to scan drives and active S3 buckets for music."""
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

    serialized = _serialize_job(job)
    publish_event("scan.status", source="api", data=serialized)

    scan_drives_task.send(
        job_id=job_id,
        drive_paths=payload.drive_paths,
        include_system=payload.include_system,
        include_s3=payload.include_s3,
    )
    return {"job": serialized}


@app.post("/api/tracks/purge")
def purge_and_reindex(payload: PurgeIndexRequest, db: Session = Depends(get_db)) -> dict[str, object]:
    """Purge indexed tracks (scoped to all, local, or s3) and optionally trigger a full re-index."""
    if payload.scope == "all":
        delete_tracks_stmt = delete(Track)
    else:
        delete_tracks_stmt = delete(Track).where(Track.storage_backend == payload.scope)

    deleted_tracks = int(db.execute(delete_tracks_stmt).rowcount or 0)
    cleared_jobs = 0
    if payload.clear_scan_jobs:
        cleared_jobs = int(db.execute(delete(ScanJob)).rowcount or 0)
        clear_scan_snapshots()

    db.commit()

    publish_event(
        "tracks.purged",
        source="api",
        data={
            "scope": payload.scope,
            "deleted_tracks": deleted_tracks,
            "cleared_jobs": cleared_jobs,
            "reindex": payload.reindex,
        },
    )

    queued_job: dict[str, object] | None = None
    if payload.reindex:
        job_id = str(uuid.uuid4())
        drive_paths = ["s3"] if payload.scope == "s3" else None
        include_s3 = payload.scope in ("all", "s3")
        requested = ["__purge_reindex__", payload.scope]

        job = ScanJob(
            id=job_id,
            status="queued",
            drives_requested=requested,
            drives_scanned=[],
        )
        db.add(job)
        db.commit()

        queued_job = _serialize_job(job)
        publish_event("scan.status", source="api", data=queued_job)
        scan_drives_task.send(
            job_id=job_id,
            drive_paths=drive_paths,
            include_system=False,
            include_s3=include_s3,
        )

    return {
        "ok": True,
        "scope": payload.scope,
        "deleted_tracks": deleted_tracks,
        "cleared_jobs": cleared_jobs,
        "reindex": payload.reindex,
        "job": queued_job,
    }


@app.post("/api/tracks/upload")
def upload_tracks(
    files: list[UploadFile] = File(...),
    destination: str = Form("s3"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Accept a server drive key, defaulting to S3 for older clients."""
    cfg = get_effective_s3_config(db) if destination == "s3" else None
    if cfg and not cfg.is_active:
        raise HTTPException(
            status_code=400,
            detail="S3 / R2 secondary storage is not enabled and configured in Settings.",
        )

    if not files:
        raise HTTPException(status_code=400, detail="No audio files supplied")

    max_bytes = settings.upload_max_size_mb * 1024 * 1024
    directory = None if cfg else local_upload_directory(
        destination, discover_mounted_drives(settings.drives_root, settings.storage_root)
    )
    s3_client = create_s3_client(cfg) if cfg else None
    uploaded_tracks: list[dict[str, object]] = []
    errors: list[dict[str, str]] = []

    for index, upload in enumerate(files, start=1):
        original_name = sanitize_filename((upload.filename or f"upload-{index}.mp3").replace("\\", "/"))
        ext = Path(original_name).suffix.lower()
        if ext not in settings.audio_extensions:
            errors.append(
                {
                    "file_name": original_name,
                    "error": f"Unsupported audio format '{ext or 'unknown'}'",
                }
            )
            continue

        tmp_path: Path | None = None
        local_path: Path | None = None
        try:
            fd, tmp_name = tempfile.mkstemp(prefix="mirelune-upload-", suffix=ext)
            tmp_path = Path(tmp_name)
            written = 0
            with open(fd, "wb") as out_file:
                while True:
                    chunk = upload.file.read(1024 * 1024)
                    if not chunk:
                        break
                    written += len(chunk)
                    if written > max_bytes:
                        raise ValueError(
                            f"File exceeds {settings.upload_max_size_mb} MB upload limit"
                        )
                    out_file.write(chunk)

            if written == 0:
                raise ValueError("The audio file is empty")

            publish_event(
                "upload.progress",
                source="api",
                data={
                    "file_name": original_name,
                    "index": index,
                    "total": len(files),
                    "stage": "uploading",
                },
            )

            parsed = extract_audio_tags(tmp_path, fallback_title=Path(original_name).stem)
            content_type = resolve_audio_mime(original_name, upload.content_type)
            s3_key = None
            if cfg and s3_client:
                s3_key = build_unique_s3_key(s3_client, cfg, original_name)
                upload_file_to_s3(cfg, tmp_path, s3_key, content_type)
                file_uri = f"s3://{cfg.bucket}/{s3_key}"
                modified_ns = time.time_ns()
            else:
                if parsed.duration_seconds is None and parsed.sample_rate is None:
                    raise ValueError("Could not read audio data in this file")
                local_path = save_local_audio(directory, tmp_path, original_name, written)
                file_uri = str(local_path)
                modified_ns = local_path.stat().st_mtime_ns

            now = datetime.now(timezone.utc)
            row = {
                "file_path": file_uri,
                "storage_backend": "s3" if cfg else "local",
                "drive_key": destination,
                "s3_bucket": cfg.bucket if cfg else None,
                "s3_key": s3_key,
                "content_type": content_type,
                "file_name": original_name,
                "extension": ext,
                "size_bytes": written,
                "mtime_ns": modified_ns,
                "title": parsed.title,
                "artist": parsed.artist,
                "album": parsed.album,
                "album_artist": parsed.album_artist,
                "genre": parsed.genre,
                "track_number": parsed.track_number,
                "duration_seconds": parsed.duration_seconds,
                "bitrate": parsed.bitrate,
                "sample_rate": parsed.sample_rate,
                "discovered_at": now,
                "updated_at": now,
            }
            stmt = insert(Track).values([row])
            upsert_stmt = stmt.on_conflict_do_update(
                index_elements=[Track.file_path],
                set_={
                    k: getattr(stmt.excluded, k)
                    for k in row
                    if k not in ("file_path", "discovered_at")
                },
            ).returning(Track)

            saved_track = db.scalars(upsert_stmt).one()
            serialized = _serialize_track(saved_track)
            db.commit()
            uploaded_tracks.append(serialized)
        except Exception as exc:
            db.rollback()
            if local_path is not None:
                local_path.unlink(missing_ok=True)
            logger.warning("Upload failed for %s: %s", original_name, exc)
            errors.append({"file_name": original_name, "error": str(exc)})
        finally:
            try:
                upload.file.close()
            except Exception:
                pass
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)

    if uploaded_tracks:
        publish_event(
            "upload.completed",
            source="api",
            data={
                "count": len(uploaded_tracks),
                "destination": destination,
                "bucket": cfg.bucket if cfg else None,
                "titles": [t["title"] for t in uploaded_tracks[:5]],
            },
        )
        publish_event(
            "tracks.updated",
            source="api",
            data={"uploaded": len(uploaded_tracks)},
        )

    return {
        "ok": len(uploaded_tracks) > 0 and len(errors) == 0,
        "uploaded": uploaded_tracks,
        "errors": errors,
    }


@app.delete("/api/tracks/{track_id}")
def delete_track(
    track_id: int,
    delete_from_s3: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Remove an indexed track (and optionally delete the S3/R2 object)."""
    track = db.get(Track, track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    s3_deleted = False
    if delete_from_s3 and track.storage_backend == "s3" and track.s3_bucket and track.s3_key:
        cfg = get_effective_s3_config(db)
        if not cfg.is_configured:
            raise HTTPException(
                status_code=400,
                detail="S3 credentials are required to delete remote bucket objects.",
            )
        delete_s3_object(cfg, track.s3_bucket, track.s3_key)
        s3_deleted = True

    db.delete(track)
    db.commit()
    publish_event(
        "tracks.updated",
        source="api",
        data={"deleted_id": track_id, "s3_deleted": s3_deleted},
    )
    return {"ok": True, "id": track_id, "s3_deleted": s3_deleted}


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
    backend: str | None = Query(default=None),
    sort: str | None = Query(default=None),
    order: str = Query(default="asc"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    include_hidden_ids: bool = False,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Query indexed audio tracks across connected drives and S3 secondary storage."""
    stmt = select(Track)
    count_stmt = select(func.count(Track.id))

    filters = [~_hidden_track()]
    if drive:
        filters.append(Track.drive_key == drive.lower())
    if backend:
        filters.append(Track.storage_backend == backend.lower())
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
            select(Track.extension).where(~_hidden_track()).distinct().order_by(Track.extension)
        ).all()
        if row[0]
    ]

    result = {
        "total": total,
        "limit": limit,
        "offset": offset,
        "formats": formats,
        "tracks": [_serialize_track(t) for t in tracks],
    }
    if include_hidden_ids:
        # Mobile retains playlist entries and likes beyond the first page of results.
        result["hidden_ids"] = db.scalars(select(Track.id).where(_hidden_track())).all()
    return result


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


def _stream_s3_track(track: Track, request: Request, db: Session) -> StreamingResponse:
    """Stream an S3 / R2 track with HTTP 206 byte-range seeking through FastAPI."""
    cfg = get_effective_s3_config(db)
    if not cfg.is_configured:
        raise HTTPException(
            status_code=503,
            detail="S3 / R2 secondary storage credentials are not configured.",
        )

    bucket = track.s3_bucket or cfg.bucket
    key = track.s3_key
    if not bucket or not key:
        raise HTTPException(status_code=404, detail="S3 object coordinates missing for track")

    client = create_s3_client(cfg)
    try:
        head = client.head_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if code in ("404", "NoSuchKey", "NotFound"):
            raise HTTPException(status_code=404, detail="Audio file not found in S3/R2 bucket") from exc
        raise HTTPException(status_code=502, detail=f"S3 head_object error: {exc}") from exc
    except BotoCoreError as exc:
        raise HTTPException(status_code=502, detail=f"S3 storage error: {exc}") from exc

    file_size = int(head.get("ContentLength") or track.size_bytes or 0)
    if file_size <= 0:
        raise HTTPException(status_code=422, detail="Audio object is empty")

    media_type = resolve_audio_mime(
        track.file_name,
        track.content_type or str(head.get("ContentType") or ""),
    )

    byte_range = _parse_byte_range(request.headers.get("range"), file_size)
    if byte_range is not None:
        start, end = byte_range
        obj = client.get_object(Bucket=bucket, Key=key, Range=f"bytes={start}-{end}")
        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
        }
        return StreamingResponse(
            iter_boto_body(obj["Body"]),
            status_code=status.HTTP_206_PARTIAL_CONTENT,
            media_type=media_type,
            headers=headers,
        )

    obj = client.get_object(Bucket=bucket, Key=key)
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
    }
    return StreamingResponse(
        iter_boto_body(obj["Body"]),
        status_code=status.HTTP_200_OK,
        media_type=media_type,
        headers=headers,
    )


@app.get("/api/tracks/{track_id}/stream")
def stream_track(track_id: int, request: Request, db: Session = Depends(get_db)) -> StreamingResponse:
    """Stream an indexed track (local disk or S3/R2 bucket) with HTTP Range support."""
    track = db.scalar(select(Track).where(Track.id == track_id, ~_hidden_track()))
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    if (track.storage_backend or "local") == "s3":
        return _stream_s3_track(track, request, db)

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

    byte_range = _parse_byte_range(request.headers.get("range"), file_size)
    if byte_range is not None:
        start, end = byte_range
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
