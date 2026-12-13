"""Physical drive and storage mount discovery helpers."""

from __future__ import annotations

import os
import shutil
from dataclasses import asdict, dataclass
from pathlib import Path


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

    def to_dict(self) -> dict[str, object]:
        """Serialize drive metadata to a JSON-friendly dictionary."""
        return asdict(self)


def _format_drive_label(name: str) -> str:
    """Format a drive directory name (e.g. 'c' -> 'C:\\') for display."""
    if len(name) == 1 and name.isalpha():
        return f"{name.upper()}:\\"
    return name


def _inspect_mount(path: Path, key: str, label: str, kind: str) -> DriveInfo | None:
    """Return disk capacity and access flags for a single mounted path."""
    if not path.exists() or not path.is_dir():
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

    if root.exists() and root.is_dir():
        try:
            children = sorted(
                (entry for entry in root.iterdir() if entry.is_dir()),
                key=lambda item: item.name.lower(),
            )
        except OSError:
            children = []

        for child in children:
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
