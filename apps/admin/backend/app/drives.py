"""Physical drive and storage mount discovery helpers."""

from __future__ import annotations

import os
import shutil
from dataclasses import asdict, dataclass
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Track
from .s3_storage import get_effective_s3_config

UPLOAD_FOLDER = "Mirelune Uploads"


@dataclass(frozen=True)
class DriveInfo:
    """Describes a mounted host drive or container storage volume."""

    key: str
    label: str
    mount_path: str
    kind: str
    readable: bool
    writable: bool
    total_bytes: int
    used_bytes: int
    free_bytes: int

    @property
    def upload_path(self) -> str | None:
        if not self.readable or not self.writable:
            return None
        if self.kind == "s3_bucket":
            return self.mount_path
        directory = Path(self.mount_path) / UPLOAD_FOLDER
        if directory.is_symlink() or (directory.exists() and (
            not directory.is_dir() or not os.access(directory, os.W_OK)
        )):
            return None
        return str(directory)

    def to_dict(self) -> dict[str, object]:
        """Serialize drive metadata to a JSON-friendly dictionary."""
        return {**asdict(self), "upload_path": self.upload_path}


def _format_drive_label(name: str) -> str:
    """Format a drive directory name (e.g. 'c' -> 'C:\\') for display."""
    if len(name) == 1 and name.isalpha():
        return f"{name.upper()}:\\"
    return name


def _inspect_mount(path: Path, key: str, label: str, kind: str) -> DriveInfo | None:
    """Return disk capacity and access flags for a single mounted path."""
    if path.is_symlink() or not path.exists() or not path.is_dir():
        return None

    readable = os.access(path, os.R_OK)
    writable = os.access(path, os.W_OK)

    # Confirm directory listing works before marking readable; unmounted folders return empty.
    try:
        with os.scandir(path) as entries:
            next(entries, None)
    except PermissionError:
        readable = False
    except OSError:
        readable = False

    total_bytes = used_bytes = free_bytes = 0
    try:
        usage = shutil.disk_usage(path)
        total_bytes = usage.total
        used_bytes = usage.used
        free_bytes = usage.free
    except OSError:
        pass

    return DriveInfo(
        key=key,
        label=label,
        mount_path=str(path),
        kind=kind,
        readable=readable,
        writable=writable,
        total_bytes=total_bytes,
        used_bytes=used_bytes,
        free_bytes=free_bytes,
    )


def discover_mounted_drives(drives_root: str, storage_root: str) -> list[DriveInfo]:
    """Discover all mounted physical drives under drives_root plus Mirelune storage."""
    results: list[DriveInfo] = []
    root = Path(drives_root)

    # A stale Kiri bind can point to the empty WSL /mnt/<letter> directory
    # instead of the root of the Windows drive. Never accept uploads there.
    stale_mounts = set()
    try:
        for line in Path("/proc/self/mountinfo").read_text().splitlines():
            source, target = line.split()[3:5]
            if source == f"/mnt/{Path(target).name}" and Path(target).parent == root:
                stale_mounts.add(Path(target))
    except OSError:
        pass

    if root.exists() and root.is_dir():
        try:
            children = sorted(
                (entry for entry in root.iterdir() if entry.is_dir()),
                key=lambda item: item.name.lower(),
            )
        except OSError:
            children = []

        for child in children:
            if child in stale_mounts:
                continue
            info = _inspect_mount(
                path=child,
                key=child.name.lower(),
                label=_format_drive_label(child.name),
                kind="physical_drive",
            )
            if info is not None:
                results.append(info)

    storage = Path(storage_root)
    storage_info = _inspect_mount(
        path=storage,
        key="storage",
        label="Mirelune Storage",
        kind="storage_volume",
    )
    if storage_info is not None:
        results.append(storage_info)

    return results


def append_s3_drive_info(drives: list[DriveInfo], db: Session) -> list[DriveInfo]:
    """Append active S3 / R2 secondary storage as a virtual drive entry."""
    cfg = get_effective_s3_config(db)
    if not cfg.is_active:
        return drives

    used_bytes = int(
        db.scalar(
            select(func.coalesce(func.sum(Track.size_bytes), 0)).where(
                Track.storage_backend == "s3",
                Track.s3_bucket == cfg.bucket,
                Track.s3_key.startswith(cfg.key_prefix, autoescape=True),
            )
        )
        or 0
    )
    mount_uri = f"s3://{cfg.bucket}/{cfg.key_prefix}".rstrip("/")
    drives.append(
        DriveInfo(
            key="s3",
            label=f"{cfg.provider_name} ({cfg.bucket})",
            mount_path=mount_uri,
            kind="s3_bucket",
            readable=True,
            writable=True,
            total_bytes=0,
            used_bytes=used_bytes,
            free_bytes=0,
        )
    )
    return drives
