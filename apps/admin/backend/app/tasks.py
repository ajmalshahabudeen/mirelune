"""Dramatiq broker configuration and background drive-scanning tasks."""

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
from sqlalchemy.dialects.postgresql import insert

from .config import get_settings
from .db import ScanJob, SessionLocal, Track, init_db_with_retry
from .drives import discover_mounted_drives
from .scanner import ExtractedTrack, ScanSummary, scan_directories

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


def _get_redis_client() -> redis.Redis:
    """Create a short-lived Redis client for publishing scan status snapshots."""
    return redis.Redis.from_url(settings.redis_url, decode_responses=True)


def _publish_scan_snapshot(job_id: str, payload: dict[str, object]) -> None:
    """Store live scan progress in Redis without failing the scan if Redis hiccups."""
    try:
        client = _get_redis_client()
        encoded = json.dumps(payload, default=str)
        client.setex(f"mirelune:scan:{job_id}", 3600, encoded)
        client.setex("mirelune:scan:latest", 3600, encoded)
    except Exception as exc:
        logger.debug("Redis progress snapshot skipped for %s: %s", job_id, exc)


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
            "drive_key",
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


def _resolve_scan_roots(requested_paths: list[str] | None) -> list[Path]:
    """Resolve requested drive paths or fall back to all readable mounted drives."""
    drives_root = Path(settings.drives_root)
    storage_root = Path(settings.storage_root)

    if requested_paths:
        allowed_roots = [
            Path(d.mount_path).resolve()
            for d in discover_mounted_drives(settings.drives_root, settings.storage_root)
            if d.readable
        ]
        resolved: list[Path] = []
        for raw in requested_paths:
            candidate = Path(raw).resolve()
            if not candidate.exists() or not candidate.is_dir():
                continue
            if any(candidate == root or root in candidate.parents for root in allowed_roots):
                resolved.append(candidate)
        return resolved

    discovered = discover_mounted_drives(str(drives_root), str(storage_root))
    return [Path(d.mount_path) for d in discovered if d.readable]


@dramatiq.actor(max_retries=3, time_limit=3_600_000)
def scan_drives_task(
    job_id: str,
    drive_paths: list[str] | None = None,
    include_system: bool = False,
) -> None:
    """Scan all selected/connected physical drives for audio files and index them."""
    init_db_with_retry(max_attempts=5, delay_seconds=1.0)
    started_at = datetime.now(timezone.utc)

    with SessionLocal() as db:
        job = db.get(ScanJob, job_id)
        if job is not None:
            job.status = "running"
            job.started_at = started_at
            db.commit()

    roots = _resolve_scan_roots(drive_paths)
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
