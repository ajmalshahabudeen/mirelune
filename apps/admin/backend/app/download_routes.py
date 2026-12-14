"""Analyze first, then enqueue only confirmed entries from a short-lived server preview."""

import json
import logging
import uuid

import redis
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .config import get_settings
from .db import MusicDownload, Track, get_db, hidden_track
from .downloads import download_path, fail, locations, resolve_destination
from .realtime import publish_event
from .tasks import download_song_task
from .youtube import MAX_SONGS, DownloadError, analyze

router = APIRouter(prefix="/api")
logger = logging.getLogger("mirelune.downloads")
cache = redis.Redis.from_url(get_settings().redis_url, socket_connect_timeout=3, socket_timeout=5)


class AnalyzeRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    preview_id: str = Field(pattern="^[0-9a-f]{32}$")
    video_ids: list[str] = Field(min_length=1, max_length=MAX_SONGS)


@router.get("/settings/downloads")
def download_settings(db: Session = Depends(get_db)):
    selected, drives = locations(db)
    return {
        "destination": selected,
        "locations": [
            {"key": drive.key, "label": drive.label, "path": path, "free_bytes": drive.free_bytes}
            for drive in drives if (path := download_path(drive))
        ],
    }


@router.post("/downloads/analyze")
def preview(payload: AnalyzeRequest, request: Request):
    try:
        client = request.client.host if request.client else "unknown"
        key = f"mirelune:analyze:{client}"
        count, _ = cache.pipeline().incr(key).expire(key, 60, nx=True).execute()
        if count > 20:
            raise HTTPException(429, "Too many links. Try again in a minute.")
        result = analyze(payload.url)
        token = uuid.uuid4().hex
        cache.setex(f"mirelune:preview:{token}", 1800, json.dumps(result["songs"]))
        return {"preview_id": token, **result}
    except DownloadError as exc:
        raise HTTPException(400, str(exc)) from exc
    except HTTPException:
        raise
    except redis.RedisError as exc:
        raise HTTPException(503, "The download queue is unavailable.") from exc
    except Exception as exc:
        logger.warning("YouTube analysis failed: %s", exc)
        raise HTTPException(502, "Could not read this link. Check that it is public and try again.") from exc


@router.post("/downloads", status_code=202)
def confirm(payload: Selection, db: Session = Depends(get_db)):
    key = f"mirelune:preview:{payload.preview_id}"
    expired = HTTPException(409, "This preview expired or was already used. Analyze the link again.")
    try:
        raw = cache.get(key)
        if not raw:
            raise expired
        songs = {song["id"]: song for song in json.loads(raw)}
        selected = set(payload.video_ids)
        if not selected.issubset(songs):
            raise HTTPException(400, "Select only songs from this preview.")
        destination, drives = locations(db)
        resolve_destination(destination, drives)
        # Serialize capacity checks across simultaneous playlist confirmations.
        db.execute(text("SELECT pg_advisory_xact_lock(88421002)"))
        pending = db.scalar(select(func.count()).select_from(MusicDownload).where(
            MusicDownload.finished_at.is_(None)
        ))
        if pending + len(selected) > MAX_SONGS:
            raise HTTPException(429, "The download queue is full. Try again after some songs finish.")
        if not cache.getdel(key):
            raise expired
    except DownloadError as exc:
        raise HTTPException(409, str(exc)) from exc
    except redis.RedisError as exc:
        raise HTTPException(503, "The download queue is unavailable.") from exc

    jobs = [
        MusicDownload(
            id=uuid.uuid4().hex, video_id=song["id"], title=song["title"],
            artist=song["artist"], destination=destination,
        )
        for song in songs.values() if song["id"] in selected
    ]
    db.add_all(jobs)
    db.commit()
    try:
        for index, job in enumerate(jobs):
            download_song_task.send(job.id)
    except Exception:
        logger.exception("Could not enqueue downloads")
        for unsent in jobs[index:]:
            fail(unsent, "Queue unavailable. Try again.")
        db.commit()
    publish_event("downloads.updated", source="api")
    return {"jobs": [serialize(job) for job in jobs]}


def serialize(job: MusicDownload) -> dict:
    return {
        "id": job.id, "title": job.title, "artist": job.artist, "destination": job.destination,
        "status": job.status, "progress": job.progress, "error": job.error,
        "track_id": job.track_id, "created_at": job.created_at, "finished_at": job.finished_at,
    }


@router.get("/downloads")
def history(
    limit: int = Query(50, ge=1, le=1000), db: Session = Depends(get_db), offset: int = 0,
):
    if offset < 0:
        raise HTTPException(400, "Invalid history offset.")
    active = []
    if not offset:
        active = db.scalars(select(MusicDownload).where(
            MusicDownload.finished_at.is_(None)
        ).order_by(MusicDownload.created_at)).all()
    recent = db.scalars(
        select(MusicDownload).outerjoin(Track, Track.id == MusicDownload.track_id)
        .where(MusicDownload.finished_at.is_not(None), Track.id.is_(None) | ~hidden_track())
        .order_by(MusicDownload.finished_at.desc(), MusicDownload.id).offset(offset).limit(limit + 1)
    ).all()
    return {"jobs": [serialize(job) for job in [*active, *recent[:limit]]], "more": len(recent) > limit}
