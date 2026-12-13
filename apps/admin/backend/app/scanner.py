"""Resilient multi-drive audio scanner and metadata extractor."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from mutagen import File as MutagenFile

logger = logging.getLogger("mirelune.scanner")


@dataclass
class ExtractedTrack:
    """Normalized audio file record ready for database persistence."""

    file_path: str
    drive_key: str
    file_name: str
    extension: str
    size_bytes: int
    mtime_ns: int
    title: str
    artist: str | None
    album: str | None
    album_artist: str | None
    genre: str | None
    track_number: int | None
    duration_seconds: float | None
    bitrate: int | None
    sample_rate: int | None
    storage_backend: str = "local"
    s3_bucket: str | None = None
    s3_key: str | None = None
    content_type: str | None = None


@dataclass
class ScanSummary:
    """Counters produced by scanning one or more mounted drives."""

    drives_scanned: list[str]
    files_found: int = 0
    tracks_indexed: int = 0
    errors_skipped: int = 0


def _first_tag(tags: object, keys: tuple[str, ...]) -> str | None:
    """Extract the first non-empty string value from mutagen tag mappings."""
    if not tags or not hasattr(tags, "get"):
        return None
    for key in keys:
        try:
            raw = tags.get(key)
        except Exception:
            continue
        if raw is None:
            continue
        if isinstance(raw, (list, tuple)):
            value = raw[0] if raw else None
        else:
            value = raw
        if value is not None:
            text = str(value).strip()
            if text:
                return text
    return None


def _parse_track_number(raw: str | None) -> int | None:
    """Parse track number strings like '3' or '03/12' into an integer."""
    if not raw:
        return None
    head = raw.split("/", 1)[0].strip()
    try:
        number = int(head)
        return number if number >= 0 else None
    except ValueError:
        return None


def _infer_drive_key(file_path: Path, drives_root: Path, storage_root: Path) -> str:
    """Determine which drive key or storage bucket owns file_path."""
    try:
        rel = file_path.relative_to(drives_root)
        if rel.parts:
            return rel.parts[0].lower()
    except ValueError:
        pass
    try:
        file_path.relative_to(storage_root)
        return "storage"
    except ValueError:
        return "local"


@dataclass
class ParsedAudioTags:
    """Audio tag and stream metadata extracted via mutagen."""

    title: str
    artist: str | None
    album: str | None
    album_artist: str | None
    genre: str | None
    track_number: int | None
    duration_seconds: float | None
    bitrate: int | None
    sample_rate: int | None


def extract_audio_tags(file_path: Path, fallback_title: str | None = None) -> ParsedAudioTags:
    """Extract audio tags and duration from any local or temporary audio file."""
    title = fallback_title or file_path.stem
    artist = album = album_artist = genre = None
    track_number = bitrate = sample_rate = None
    duration_seconds: float | None = None

    try:
        audio = MutagenFile(str(file_path), easy=True)
        if audio is not None:
            tags = getattr(audio, "tags", None)
            title = _first_tag(tags, ("title",)) or title
            artist = _first_tag(tags, ("artist",))
            album = _first_tag(tags, ("album",))
            album_artist = _first_tag(tags, ("albumartist", "album artist"))
            genre = _first_tag(tags, ("genre",))
            track_number = _parse_track_number(_first_tag(tags, ("tracknumber", "track")))

            info = getattr(audio, "info", None)
            if info is not None:
                length = getattr(info, "length", None)
                if isinstance(length, (int, float)) and length >= 0:
                    duration_seconds = round(float(length), 2)
                raw_bitrate = getattr(info, "bitrate", None)
                if isinstance(raw_bitrate, int) and raw_bitrate > 0:
                    bitrate = raw_bitrate
                raw_sample_rate = getattr(info, "sample_rate", None)
                if isinstance(raw_sample_rate, int) and raw_sample_rate > 0:
                    sample_rate = raw_sample_rate
    except Exception as exc:
        logger.debug("Tag read fallback for %s: %s", file_path, exc)

    return ParsedAudioTags(
        title=title,
        artist=artist,
        album=album,
        album_artist=album_artist,
        genre=genre,
        track_number=track_number,
        duration_seconds=duration_seconds,
        bitrate=bitrate,
        sample_rate=sample_rate,
    )


def extract_audio_metadata(file_path: Path, drives_root: Path, storage_root: Path) -> ExtractedTrack:
    """Read filesystem stats and audio tags, falling back safely if tags are unreadable."""
    stat = file_path.stat()
    parsed = extract_audio_tags(file_path)

    return ExtractedTrack(
        file_path=str(file_path),
        storage_backend="local",
        drive_key=_infer_drive_key(file_path, drives_root, storage_root),
        file_name=file_path.name,
        extension=file_path.suffix.lower(),
        size_bytes=stat.st_size,
        mtime_ns=stat.st_mtime_ns,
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


def _should_skip_directory(
    dir_name: str,
    depth: int,
    exclude_dirs: frozenset[str],
    exclude_root_dirs: frozenset[str],
    skip_os_folders: bool,
) -> bool:
    """Return True if a directory belongs to Windows, Program, Linux OS, or dev caches."""
    if not skip_os_folders:
        return False
    lowered = dir_name.lower()
    if lowered in exclude_dirs:
        return True
    if lowered.startswith("$") or lowered.startswith("found."):
        return True
    if depth == 0 and lowered in exclude_root_dirs:
        return True
    return False


def scan_directories(
    roots: list[Path],
    drives_root: Path,
    storage_root: Path,
    audio_extensions: frozenset[str],
    exclude_dirs: frozenset[str],
    batch_size: int,
    on_batch: Callable[[list[ExtractedTrack], ScanSummary], None],
    exclude_root_dirs: frozenset[str] = frozenset(),
) -> ScanSummary:
    """Recursively scan root directories while skipping Windows, Program, and Linux OS folders."""
    summary = ScanSummary(drives_scanned=[str(root) for root in roots])
    batch: list[ExtractedTrack] = []
    skip_os_folders = bool(exclude_dirs or exclude_root_dirs)
    stack: list[tuple[Path, int]] = [(root, 0) for root in reversed(roots)]

    while stack:
        current, depth = stack.pop()
        try:
            with os.scandir(current) as it:
                entries = list(it)
        except (PermissionError, OSError) as exc:
            summary.errors_skipped += 1
            logger.debug("Skipping unreadable directory %s: %s", current, exc)
            continue

        for entry in entries:
            try:
                is_symlink = entry.is_symlink()
                if is_symlink:
                    continue
                if entry.is_dir(follow_symlinks=False):
                    if _should_skip_directory(
                        entry.name,
                        depth,
                        exclude_dirs,
                        exclude_root_dirs,
                        skip_os_folders,
                    ):
                        continue
                    stack.append((Path(entry.path), depth + 1))
                elif entry.is_file(follow_symlinks=False):
                    ext = Path(entry.name).suffix.lower()
                    if ext not in audio_extensions:
                        continue
                    summary.files_found += 1
                    track = extract_audio_metadata(Path(entry.path), drives_root, storage_root)
                    batch.append(track)
                    if len(batch) >= batch_size:
                        summary.tracks_indexed += len(batch)
                        on_batch(batch, summary)
                        batch = []
            except (PermissionError, OSError) as exc:
                summary.errors_skipped += 1
                logger.debug("Skipping entry %s: %s", entry.path, exc)

    if batch:
        summary.tracks_indexed += len(batch)
        on_batch(batch, summary)

    return summary
