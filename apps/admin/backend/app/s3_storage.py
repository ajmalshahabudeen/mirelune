"""S3 and S3-compatible (Cloudflare R2, MinIO, etc.) secondary storage service."""

from __future__ import annotations

import base64
import hashlib
import logging
import mimetypes
import re
import tempfile
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator

import boto3
from botocore.client import BaseClient
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from .config import get_settings
from .db import StorageSetting

logger = logging.getLogger("mirelune.s3")

ENC_PREFIX = "enc::"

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


@dataclass(frozen=True)
class EffectiveS3Config:
    """Resolved S3 / R2 configuration loaded from PostgreSQL with .env fallback."""

    enabled: bool
    provider_name: str
    endpoint_url: str
    region: str
    bucket: str
    access_key_id: str
    secret_access_key: str
    key_prefix: str
    force_path_style: bool
    public_base_url: str
    source: str = "db"
    updated_at: str | None = None

    @property
    def is_configured(self) -> bool:
        """Return True when minimum credentials and bucket name are present."""
        return bool(
            self.bucket.strip()
            and self.access_key_id.strip()
            and self.secret_access_key.strip()
        )

    @property
    def is_active(self) -> bool:
        """Return True when S3 secondary storage is both enabled and configured."""
        return self.enabled and self.is_configured


def _get_fernet() -> Fernet:
    """Derive a deterministic Fernet cipher from settings encryption secret."""
    settings = get_settings()
    raw_secret = (settings.settings_encryption_key or settings.better_auth_secret).encode("utf-8")
    digest = hashlib.sha256(raw_secret).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(value: str | None) -> str | None:
    """Encrypt a secret string before storing it in PostgreSQL."""
    if not value:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if cleaned.startswith(ENC_PREFIX):
        return cleaned
    token = _get_fernet().encrypt(cleaned.encode("utf-8")).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_secret(value: str | None) -> str:
    """Decrypt a stored secret string, handling plaintext fallback safely."""
    if not value:
        return ""
    if not value.startswith(ENC_PREFIX):
        return value
    token = value[len(ENC_PREFIX) :]
    try:
        return _get_fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except InvalidToken:
        logger.warning("Stored S3 secret could not be decrypted with current secret key")
        return ""


def mask_secret(secret: str) -> str | None:
    """Return a masked preview string for UI display without exposing the secret."""
    if not secret:
        return None
    if len(secret) <= 4:
        return "••••"
    return f"••••••••{secret[-4:]}"


def normalize_endpoint_url(raw: str | None) -> str:
    """Normalize an optional S3/R2 endpoint URL."""
    cleaned = (raw or "").strip().rstrip("/")
    if not cleaned:
        return ""
    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"
    return cleaned


def normalize_key_prefix(raw: str | None) -> str:
    """Normalize S3 object key prefix (no leading slash, trailing slash if non-empty)."""
    cleaned = (raw or "").strip().lstrip("/")
    if not cleaned:
        return ""
    return cleaned.rstrip("/") + "/"


def sanitize_filename(filename: str) -> str:
    """Keep readable track filenames while stripping path traversal and unsafe control chars."""
    name = Path(filename).name
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip()
    return name or f"track-{uuid.uuid4().hex[:8]}.mp3"


def resolve_audio_mime(filename_or_ext: str, explicit_content_type: str | None = None) -> str:
    """Pick the best audio MIME type for uploads and HTTP streaming."""
    ext = Path(filename_or_ext).suffix.lower() if "." in filename_or_ext else filename_or_ext.lower()
    if ext in AUDIO_MIME_FALLBACKS:
        return AUDIO_MIME_FALLBACKS[ext]
    if explicit_content_type and explicit_content_type.startswith("audio/"):
        return explicit_content_type
    guessed = mimetypes.guess_type(filename_or_ext)[0]
    return guessed or "application/octet-stream"


def get_effective_s3_config(db: Session) -> EffectiveS3Config:
    """Load S3 config from PostgreSQL StorageSetting, falling back to .env defaults."""
    settings = get_settings()
    row = db.get(StorageSetting, "default")
    if row is not None:
        return EffectiveS3Config(
            enabled=bool(row.enabled),
            provider_name=row.provider_name or "Cloudflare R2",
            endpoint_url=normalize_endpoint_url(row.endpoint_url),
            region=(row.region or "auto").strip() or "auto",
            bucket=(row.bucket or "").strip(),
            access_key_id=(row.access_key_id or "").strip(),
            secret_access_key=decrypt_secret(row.secret_access_key),
            key_prefix=normalize_key_prefix(row.key_prefix),
            force_path_style=bool(row.force_path_style),
            public_base_url=(row.public_base_url or "").strip().rstrip("/"),
            source="db",
            updated_at=row.updated_at.isoformat() if row.updated_at else None,
        )

    return EffectiveS3Config(
        enabled=bool(settings.s3_enabled),
        provider_name=settings.s3_provider_name or "Cloudflare R2",
        endpoint_url=normalize_endpoint_url(settings.s3_endpoint_url),
        region=(settings.s3_region or "auto").strip() or "auto",
        bucket=settings.s3_bucket.strip(),
        access_key_id=settings.s3_access_key_id.strip(),
        secret_access_key=settings.s3_secret_access_key.strip(),
        key_prefix=normalize_key_prefix(settings.s3_key_prefix),
        force_path_style=bool(settings.s3_force_path_style),
        public_base_url=settings.s3_public_base_url.strip().rstrip("/"),
        source="env",
        updated_at=None,
    )


def serialize_s3_config(cfg: EffectiveS3Config) -> dict[str, object]:
    """Serialize S3 configuration safely without exposing secret_access_key."""
    return {
        "enabled": cfg.enabled,
        "configured": cfg.is_configured,
        "active": cfg.is_active,
        "provider_name": cfg.provider_name,
        "endpoint_url": cfg.endpoint_url,
        "region": cfg.region,
        "bucket": cfg.bucket,
        "access_key_id": cfg.access_key_id,
        "has_secret_key": bool(cfg.secret_access_key),
        "secret_access_key_preview": mask_secret(cfg.secret_access_key),
        "key_prefix": cfg.key_prefix,
        "force_path_style": cfg.force_path_style,
        "public_base_url": cfg.public_base_url,
        "source": cfg.source,
        "updated_at": cfg.updated_at,
    }


def create_s3_client(cfg: EffectiveS3Config) -> BaseClient:
    """Create a boto3 S3 client configured for AWS S3, Cloudflare R2, MinIO, or S3-compatible stores."""
    if not cfg.is_configured:
        raise ValueError("S3 bucket, access key ID, and secret access key are required")

    addressing_style = "path" if cfg.force_path_style else "auto"
    boto_cfg = BotoConfig(
        signature_version="s3v4",
        s3={"addressing_style": addressing_style},
        connect_timeout=10,
        read_timeout=60,
        retries={"max_attempts": 3, "mode": "standard"},
    )
    kwargs: dict[str, object] = {
        "service_name": "s3",
        "region_name": cfg.region or "auto",
        "aws_access_key_id": cfg.access_key_id,
        "aws_secret_access_key": cfg.secret_access_key,
        "config": boto_cfg,
    }
    if cfg.endpoint_url:
        kwargs["endpoint_url"] = cfg.endpoint_url
    return boto3.client(**kwargs)  # type: ignore[arg-type]


def test_s3_connection(cfg: EffectiveS3Config) -> dict[str, object]:
    """Verify bucket reachability and list permissions for the given S3/R2 configuration."""
    started = time.perf_counter()
    if not cfg.is_configured:
        return {
            "ok": False,
            "error": "Bucket name, Access Key ID, and Secret Access Key are required.",
            "latency_ms": 0,
        }
    try:
        client = create_s3_client(cfg)
        client.head_bucket(Bucket=cfg.bucket)
        sample = client.list_objects_v2(
            Bucket=cfg.bucket,
            Prefix=cfg.key_prefix,
            MaxKeys=10,
        )
        latency_ms = round((time.perf_counter() - started) * 1000, 1)
        contents = sample.get("Contents") or []
        return {
            "ok": True,
            "bucket": cfg.bucket,
            "endpoint_url": cfg.endpoint_url or "AWS S3 Default",
            "region": cfg.region,
            "key_prefix": cfg.key_prefix,
            "sample_object_count": len(contents),
            "latency_ms": latency_ms,
        }
    except (ClientError, BotoCoreError, ValueError) as exc:
        latency_ms = round((time.perf_counter() - started) * 1000, 1)
        return {
            "ok": False,
            "error": str(exc),
            "latency_ms": latency_ms,
        }


def build_unique_s3_key(client: BaseClient, cfg: EffectiveS3Config, filename: str) -> str:
    """Build a collision-safe S3 key under the configured key prefix."""
    safe_name = sanitize_filename(filename)
    candidate = f"{cfg.key_prefix}{safe_name}"
    try:
        client.head_object(Bucket=cfg.bucket, Key=candidate)
        stem = Path(safe_name).stem
        suffix = Path(safe_name).suffix
        return f"{cfg.key_prefix}{stem}-{uuid.uuid4().hex[:6]}{suffix}"
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if code in ("404", "NoSuchKey", "NotFound"):
            return candidate
        raise


def upload_file_to_s3(
    cfg: EffectiveS3Config,
    local_path: Path,
    s3_key: str,
    content_type: str,
) -> None:
    """Upload a local file to S3/R2 secondary storage."""
    client = create_s3_client(cfg)
    client.upload_file(
        str(local_path),
        cfg.bucket,
        s3_key,
        ExtraArgs={"ContentType": content_type},
    )


def delete_s3_object(cfg: EffectiveS3Config, bucket: str, s3_key: str) -> None:
    """Delete an object from S3/R2."""
    client = create_s3_client(cfg)
    client.delete_object(Bucket=bucket, Key=s3_key)


def iter_s3_audio_objects(
    cfg: EffectiveS3Config,
    audio_extensions: frozenset[str],
) -> Iterator[dict[str, object]]:
    """Yield metadata dicts for every audio object found under cfg.key_prefix."""
    client = create_s3_client(cfg)
    paginator = client.get_paginator("list_objects_v2")
    pages = paginator.paginate(Bucket=cfg.bucket, Prefix=cfg.key_prefix)
    for page in pages:
        for obj in page.get("Contents") or []:
            key = str(obj.get("Key") or "")
            if not key or key.endswith("/"):
                continue
            ext = Path(key).suffix.lower()
            if ext not in audio_extensions:
                continue
            size = int(obj.get("Size") or 0)
            last_mod = obj.get("LastModified")
            mtime_ns = int(last_mod.timestamp() * 1_000_000_000) if last_mod else 0
            yield {
                "key": key,
                "file_name": Path(key).name,
                "extension": ext,
                "size_bytes": size,
                "mtime_ns": mtime_ns,
            }


def download_s3_object_to_temp(cfg: EffectiveS3Config, bucket: str, s3_key: str, suffix: str) -> Path:
    """Download an S3 audio object to a temporary file for mutagen metadata extraction."""
    client = create_s3_client(cfg)
    fd, tmp_name = tempfile.mkstemp(prefix="mirelune-s3-", suffix=suffix)
    tmp_path = Path(tmp_name)
    try:
        with open(fd, "wb") as handle:
            client.download_fileobj(bucket, s3_key, handle)
        return tmp_path
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def iter_boto_body(body: object, chunk_size: int = 64 * 1024) -> Iterator[bytes]:
    """Stream chunks from a botocore StreamingBody and always close the underlying socket."""
    try:
        iter_chunks = getattr(body, "iter_chunks", None)
        if callable(iter_chunks):
            for chunk in iter_chunks(chunk_size=chunk_size):
                if chunk:
                    yield chunk
        else:
            read_fn = getattr(body, "read")
            while True:
                data = read_fn(chunk_size)
                if not data:
                    break
                yield data
    finally:
        close_fn = getattr(body, "close", None)
        if callable(close_fn):
            close_fn()
