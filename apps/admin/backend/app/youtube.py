"""Narrow yt-dlp input to YouTube IDs and keep all working files in one directory."""

import re
from pathlib import Path
from typing import Callable
from urllib.parse import parse_qs, urlsplit

from mutagen.mp4 import MP4
from yt_dlp import YoutubeDL

from .config import get_settings
from .s3_storage import sanitize_filename

VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
MAX_SONGS = 500
OPTIONS = {
    "quiet": True, "no_warnings": True, "noprogress": True, "cachedir": False,
    "js_runtimes": {"node": {}}, "socket_timeout": 20, "retries": 2,
    "extractor_retries": 2, "fragment_retries": 2,
}


class DownloadError(Exception):
    """A message safe to display to the mobile user."""


def video_url(video_id: str) -> str:
    if not VIDEO_ID.fullmatch(video_id):
        raise DownloadError("Invalid YouTube video ID.")
    return f"https://www.youtube.com/watch?v={video_id}"


def youtube_url(raw: str) -> str:
    """Rebuild an allowlisted URL. Never pass a client URL directly to an extractor."""
    error = DownloadError("Enter a YouTube or YouTube Music song, video or playlist link.")
    try:
        url = urlsplit(raw.strip())
    except ValueError:
        raise error from None
    host = url.netloc.lower()
    if url.scheme not in ("https", "http") or host not in (
        "youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com", "youtu.be",
    ):
        raise error
    query = parse_qs(url.query)
    path = url.path.strip("/")
    if host == "youtu.be":
        video = path
    elif path in ("watch", "playlist"):
        video = query.get("v", [""])[0] if path == "watch" else ""
    elif path.startswith(("shorts/", "live/", "embed/")):
        video = path.split("/", 1)[1]
    else:
        raise error
    playlist = query.get("list", [""])[0]
    if playlist:
        if not re.fullmatch(r"[A-Za-z0-9_-]{2,128}", playlist):
            raise error
        return f"https://www.youtube.com/playlist?list={playlist}"
    return video_url(video)


def _song(entry: dict) -> dict | None:
    video_id = entry.get("id") or ""
    if not VIDEO_ID.fullmatch(video_id) or entry.get("live_status") in ("is_live", "is_upcoming"):
        return None
    if entry.get("availability") in ("private", "premium_only", "subscriber_only", "needs_auth"):
        return None
    title = entry.get("track") or entry.get("title")
    if not title or title in ("[Deleted video]", "[Private video]"):
        return None
    return {
        "id": video_id, "title": title[:500],
        "artist": entry.get("artist") or entry.get("channel") or entry.get("uploader"),
        "duration": entry.get("duration"),
    }


def analyze(raw: str) -> dict:
    url = youtube_url(raw)
    with YoutubeDL({
        **OPTIONS, "extract_flat": "in_playlist", "playlistend": MAX_SONGS + 1,
        "skip_download": True,
    }) as ydl:
        info = ydl.extract_info(url, download=False)
    if not info:
        raise DownloadError("YouTube did not return any songs for this link.")
    playlist = "entries" in info
    entries = list(info["entries"]) if playlist else [info]
    if len(entries) > MAX_SONGS:
        raise DownloadError(f"Choose a playlist with at most {MAX_SONGS} songs.")
    songs = {}
    for entry in entries:
        if entry and (song := _song(entry)):
            songs.setdefault(song["id"], song)
    if not songs:
        raise DownloadError("No available songs found. Try a public song or playlist.")
    return {
        "kind": "playlist" if playlist else "single", "title": info.get("title"),
        "songs": list(songs.values()), "skipped": len(entries) - len(songs),
    }


def download_audio(
    video_id: str, folder: Path, progress: Callable[[int], None],
) -> tuple[Path, str]:
    """Prefer native AAC, extract audio with FFmpeg when needed, and tag it for rescans."""
    settings = get_settings()
    limit = settings.upload_max_size_mb * 1024**2
    too_large = DownloadError(f"Song exceeds the {settings.upload_max_size_mb} MB limit.")

    def report(event: dict) -> None:
        loaded = event.get("downloaded_bytes") or 0
        if loaded > limit:
            raise too_large
        total = event.get("total_bytes") or event.get("total_bytes_estimate")
        if event["status"] == "finished":
            progress(94)
        elif total:
            progress(min(93, int(loaded * 93 / total)))

    def reject_live(info: dict, *, incomplete: bool) -> str | None:
        if info.get("live_status") in ("is_live", "is_upcoming") or info.get("is_live"):
            return "Live streams cannot be downloaded."
        return None

    with YoutubeDL({
        **OPTIONS,
        "noplaylist": True, "match_filter": reject_live,
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "outtmpl": str(folder / "audio.%(ext)s"),
        "max_filesize": limit, "progress_hooks": [report],
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "m4a"}],
    }) as ydl:
        info = ydl.extract_info(video_url(video_id), download=True)
    audio = folder / "audio.m4a"
    song = _song(info) if info else None
    if not song or song["id"] != video_id:
        raise DownloadError("This song is unavailable.")
    if not audio.is_file() or audio.stat().st_size > limit:
        raise too_large
    tags = MP4(audio)
    tags["©nam"] = [song["title"]]
    if song["artist"]:
        tags["©ART"] = [song["artist"]]
    if info.get("album"):
        tags["©alb"] = [info["album"]]
    tags.save()
    # Bound by bytes for Linux filesystems. Include the video ID for ambiguous titles.
    stem = song["title"].replace("/", "_").encode()[:190].decode(errors="ignore")
    return audio, sanitize_filename(f"{stem} [{video_id}].m4a")
