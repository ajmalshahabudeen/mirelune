"""Dramatiq broker configuration and background drive + S3 scanning tasks."""

from __future__ import annotations

import json
import logging
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import dramatiq
import redis
from dramatiq.brokers.redis import RedisBroker
from dramatiq.middleware import (
    AgeLimit,
    CurrentMessage,
    Retries,
    ShutdownNotifications,
    TimeLimit,
)
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .config import get_settings
from .db import ScanJob, SessionLocal, Track, init_db_with_retry
from .downloads import run_download
from .drives import discover_mounted_drives
from .realtime import publish_event
from .s3_storage import (
    download_s3_object_to_temp,
    get_effective_s3_config,
    iter_s3_audio_objects,
    resolve_audio_mime,
)
from .scanner import (
    ExtractedTrack,
    ScanSummary,
    extract_audio_tags,
    scan_directories,
)

logger = logging.getLogger("mirelune.worker")
settings = get_settings()

redis_broker = RedisBroker(
    url=settings.redis_url,
    middleware=[
        AgeLimit(),
        TimeLimit(),
        ShutdownNotifications(),
        Retries(max_retries=3, min_backoff=2000, max_backoff=30000),
        CurrentMessage(),
    ],
)
dramatiq.set_broker(redis_broker)


@dramatiq.actor(queue_name="downloads", time_limit=30 * 60 * 1000, max_retries=2)
def download_song_task(job_id: str) -> None:
    run_download(job_id)


def _get_redis_client() -> redis.Redis:
    """Create a short-lived Redis client for publishing scan status snapshots."""
    return redis.Redis.from_url(settings.redis_url, decode_responses=True)


def clear_scan_snapshots() -> None:
    """Delete cached Redis scan snapshots during an index purge."""
    try:
        client = _get_redis_client()
        keys = list(client.scan_iter("mirelune:scan:*"))
        if keys:
            client.delete(*keys)
    except Exception as exc:
        logger.debug("Redis scan cache cleanup skipped: %s", exc)


def _publish_scan_snapshot(job_id: str, payload: dict[str, object]) -> None:
    """Store live scan progress in Redis and broadcast realtime WebSocket events."""
    try:
        client = _get_redis_client()
        encoded = json.dumps(payload, default=str)
        client.setex(f"mirelune:scan:{job_id}", 3600, encoded)
        client.setex("mirelune:scan:latest", 3600, encoded)
    except Exception as exc:
        logger.debug("Redis progress snapshot skipped for %s: %s", job_id, exc)

    status_value = str(payload.get("status", "running"))
    event_type = "scan.progress" if status_value == "running" else "scan.status"
    publish_event(event_type, source="worker", data=payload)


def _upsert_tracks_batch(batch: list[ExtractedTrack]) -> None:
    """Persist a batch of scanned audio tracks into PostgreSQL idempotently."""
    if not batch:
        return
    now = datetime.now(timezone.utc)
    rows = [{**asdict(item), "discovered_at": now, "updated_at": now} for item in batch]

    stmt = insert(Track).values(rows)
    update_cols = {
        col: getattr(stmt.excluded, col)
        for col in (
            "storage_backend",
            "drive_key",
            "s3_bucket",
            "s3_key",
            "content_type",
            "file_name",
            "extension",
            "size_bytes",
            "mtime_ns",
            "title",
            "artist",
            "album",
            "album_artist",
            "genre",
            "track_number",
            "duration_seconds",
            "bitrate",
            "sample_rate",
            "updated_at",
        )
    }
    upsert_stmt = stmt.on_conflict_do_update(
        index_elements=[Track.file_path],
        set_=update_cols,
    )

    with SessionLocal() as db:
        db.execute(upsert_stmt)
        db.commit()


def _is_s3_target(raw_path: str) -> bool:
    lowered = raw_path.strip().lower()
    return lowered == "s3" or lowered.startswith("s3://")


def _resolve_scan_roots(requested_paths: list[str] | None) -> tuple[list[Path], bool]:
    """Resolve requested local drive paths and whether S3 secondary storage should be scanned."""
    drives_root = Path(settings.drives_root)
    storage_root = Path(settings.storage_root)

    if requested_paths:
        wants_s3 = any(_is_s3_target(item) for item in requested_paths)
        local_requests = [item for item in requested_paths if not _is_s3_target(item)]
        allowed_roots = [
            Path(d.mount_path).resolve()
            for d in discover_mounted_drives(settings.drives_root, settings.storage_root)
            if d.readable
        ]
        resolved: list[Path] = []
        for raw in local_requests:
            candidate = Path(raw).resolve()
            if not candidate.exists() or not candidate.is_dir():
                continue
            if any(candidate == root or root in candidate.parents for root in allowed_roots):
                resolved.append(candidate)
        return resolved, wants_s3

    discovered = discover_mounted_drives(str(drives_root), str(storage_root))
    return [Path(d.mount_path) for d in discovered if d.readable], True


def _scan_s3_bucket(
    summary: ScanSummary,
    batch_size: int,
    on_batch,
) -> None:
    """Scan an active S3 / R2 bucket and index new or updated audio objects."""
    with SessionLocal() as db:
        cfg = get_effective_s3_config(db)
        if not cfg.is_active:
            return
        existing_rows = db.execute(
            select(Track.s3_key, Track.size_bytes, Track.mtime_ns).where(
                Track.storage_backend == "s3",
                Track.s3_bucket == cfg.bucket,
            )
        ).all()

    existing_map = {
        row[0]: (int(row[1]), int(row[2]))
        for row in existing_rows
        if row[0] is not None
    }
    s3_label = f"s3://{cfg.bucket}/{cfg.key_prefix}".rstrip("/")
    if s3_label not in summary.drives_scanned:
        summary.drives_scanned.append(s3_label)

    batch: list[ExtractedTrack] = []
    for obj in iter_s3_audio_objects(cfg, settings.audio_extensions):
        key = str(obj["key"])
        size_bytes = int(obj["size_bytes"])
        mtime_ns = int(obj["mtime_ns"])
        file_name = str(obj["file_name"])
        ext = str(obj["extension"])

        summary.files_found += 1
        prev = existing_map.get(key)
        if prev is not None and prev == (size_bytes, mtime_ns):
            summary.tracks_indexed += 1
            if summary.files_found % batch_size == 0:
                on_batch([], summary)
            continue

        tmp_path: Path | None = None
        try:
            tmp_path = download_s3_object_to_temp(cfg, cfg.bucket, key, ext)
            parsed = extract_audio_tags(tmp_path, fallback_title=Path(file_name).stem)
            batch.append(
                ExtractedTrack(
                    file_path=f"s3://{cfg.bucket}/{key}",
                    storage_backend="s3",
                    drive_key="s3",
                    s3_bucket=cfg.bucket,
                    s3_key=key,
                    content_type=resolve_audio_mime(file_name),
                    file_name=file_name,
                    extension=ext,
                    size_bytes=size_bytes,
                    mtime_ns=mtime_ns,
                    title=parsed.title,
                    artist=parsed.artist,
                    album=parsed.album,
                    album_artist=parsed.album_artist,
                    genre=parsed.genre,
                    track_number=parsed.track_number,
                    duration_seconds=parsed.duration_seconds,
                    bitrate=parsed.bitrate,
                    sample_rate=parsed.sample_rate,
                )
            )
            if len(batch) >= batch_size:
                summary.tracks_indexed += len(batch)
                on_batch(batch, summary)
                batch = []
        except Exception as exc:
            summary.errors_skipped += 1
            logger.warning("Skipping unreadable S3 object %s/%s: %s", cfg.bucket, key, exc)
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)

    if batch:
        summary.tracks_indexed += len(batch)
        on_batch(batch, summary)


@dramatiq.actor(max_retries=3, time_limit=3_600_000)
def scan_drives_task(
    job_id: str,
    drive_paths: list[str] | None = None,
    include_system: bool = False,
    include_s3: bool = True,
) -> None:
    """Scan all selected/connected physical drives and active S3 buckets for audio files."""
    init_db_with_retry(max_attempts=5, delay_seconds=1.0)
    started_at = datetime.now(timezone.utc)

    with SessionLocal() as db:
        job = db.get(ScanJob, job_id)
        if job is not None:
            job.status = "running"
            job.started_at = started_at
            db.commit()

    roots, target_s3 = _resolve_scan_roots(drive_paths)
    should_scan_s3 = include_s3 and target_s3

    _publish_scan_snapshot(
        job_id,
        {
            "job_id": job_id,
            "status": "running",
            "drives_scanned": [str(r) for r in roots],
            "files_found": 0,
            "tracks_indexed": 0,
            "errors_skipped": 0,
        },
    )

    exclude_dirs = frozenset() if include_system else settings.scan_exclude_dirs
    exclude_root_dirs = (
        frozenset() if include_system else settings.scan_root_exclude_dirs
    )
    drives_root = Path(settings.drives_root)
    storage_root = Path(settings.storage_root)

    def handle_batch(batch: list[ExtractedTrack], summary: ScanSummary) -> None:
        if batch:
            _upsert_tracks_batch(batch)
        with SessionLocal() as db:
            job = db.get(ScanJob, job_id)
            if job is not None:
                job.drives_scanned = summary.drives_scanned
                job.files_found = summary.files_found
                job.tracks_indexed = summary.tracks_indexed
                job.errors_skipped = summary.errors_skipped
                db.commit()
        _publish_scan_snapshot(
            job_id,
            {
                "job_id": job_id,
                "status": "running",
                "drives_scanned": summary.drives_scanned,
                "files_found": summary.files_found,
                "tracks_indexed": summary.tracks_indexed,
                "errors_skipped": summary.errors_skipped,
            },
        )
        if batch:
            publish_event(
                "tracks.updated",
                source="worker",
                data={"job_id": job_id, "added_or_updated": len(batch)},
            )

    try:
        summary = scan_directories(
            roots=roots,
            drives_root=drives_root,
            storage_root=storage_root,
            audio_extensions=settings.audio_extensions,
            exclude_dirs=exclude_dirs,
            exclude_root_dirs=exclude_root_dirs,
            batch_size=settings.scan_batch_size,
            on_batch=handle_batch,
        )

        if should_scan_s3:
            _scan_s3_bucket(summary, settings.scan_batch_size, handle_batch)

        finished_at = datetime.now(timezone.utc)
        with SessionLocal() as db:
            job = db.get(ScanJob, job_id)
            if job is not None:
                job.status = "completed"
                job.drives_scanned = summary.drives_scanned
                job.files_found = summary.files_found
                job.tracks_indexed = summary.tracks_indexed
                job.errors_skipped = summary.errors_skipped
                job.finished_at = finished_at
                db.commit()

        _publish_scan_snapshot(
            job_id,
            {
                "job_id": job_id,
                "status": "completed",
                "drives_scanned": summary.drives_scanned,
                "files_found": summary.files_found,
                "tracks_indexed": summary.tracks_indexed,
                "errors_skipped": summary.errors_skipped,
                "finished_at": finished_at.isoformat(),
            },
        )
        publish_event(
            "tracks.updated",
            source="worker",
            data={"job_id": job_id, "tracks_indexed": summary.tracks_indexed},
        )
        logger.info(
            "Scan job %s completed: indexed=%d skipped=%d drives=%s",
            job_id,
            summary.tracks_indexed,
            summary.errors_skipped,
            summary.drives_scanned,
        )
    except Exception as exc:
        logger.exception("Scan job %s failed", job_id)
        finished_at = datetime.now(timezone.utc)
        with SessionLocal() as db:
            job = db.get(ScanJob, job_id)
            if job is not None:
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = finished_at
                db.commit()
        _publish_scan_snapshot(
            job_id,
            {
                "job_id": job_id,
                "status": "failed",
                "error_message": str(exc),
                "finished_at": finished_at.isoformat(),
            },
        )
        raise
