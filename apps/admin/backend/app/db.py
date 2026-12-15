"""PostgreSQL database models, engine setup, and resilient initialization."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Iterator

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    create_engine,
    func,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .config import get_settings

logger = logging.getLogger("mirelune.db")


class Base(DeclarativeBase):
    """Base declarative class for Mirelune database tables."""


class ScanJob(Base):
    """Tracks background Dramatiq drive scan jobs."""

    __tablename__ = "scan_jobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    status: Mapped[str] = mapped_column(String(32), default="queued", index=True)
    drives_requested: Mapped[list[str]] = mapped_column(JSONB, default=list)
    drives_scanned: Mapped[list[str]] = mapped_column(JSONB, default=list)
    files_found: Mapped[int] = mapped_column(Integer, default=0)
    tracks_indexed: Mapped[int] = mapped_column(Integer, default=0)
    errors_skipped: Mapped[int] = mapped_column(Integer, default=0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DownloadSetting(Base):
    """Only the authenticated dashboard writes the selected drive key."""

    __tablename__ = "download_settings"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    destination: Mapped[str] = mapped_column(String(32))


class MusicDownload(Base):
    """One independently recoverable worker task per selected song."""

    __tablename__ = "music_downloads"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    video_id: Mapped[str] = mapped_column(String(11))
    title: Mapped[str] = mapped_column(Text)
    artist: Mapped[str | None] = mapped_column(Text)
    destination: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="queued")
    progress: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    track_id: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True,
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)


class Track(Base):
    """Represents a music file discovered on a connected drive, local storage, or S3 bucket."""

    __tablename__ = "tracks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_path: Mapped[str] = mapped_column(Text, unique=True, index=True)
    storage_backend: Mapped[str] = mapped_column(
        String(16),
        default="local",
        server_default="local",
        index=True,
    )
    drive_key: Mapped[str] = mapped_column(String(32), index=True)
    s3_bucket: Mapped[str | None] = mapped_column(String(255), nullable=True)
    s3_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    file_name: Mapped[str] = mapped_column(Text)
    extension: Mapped[str] = mapped_column(String(16), index=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    mtime_ns: Mapped[int] = mapped_column(BigInteger, default=0)
    title: Mapped[str] = mapped_column(Text, index=True)
    artist: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    album: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    album_artist: Mapped[str | None] = mapped_column(Text, nullable=True)
    genre: Mapped[str | None] = mapped_column(String(128), nullable=True)
    track_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    bitrate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sample_rate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    discovered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class DeletedTrack(Base):
    """File deletion history survives reindexing and purges."""

    __tablename__ = "deleted_tracks"

    track_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    title: Mapped[str] = mapped_column(Text)
    file_path: Mapped[str] = mapped_column(Text)
    duration_seconds: Mapped[float | None] = mapped_column(Float)
    deleted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True,
    )


class TrackDeletionGrant(Base):
    """Issued only by the authenticated dashboard, consumed once per batch."""

    __tablename__ = "track_deletion_grants"

    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    phone: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    attempts_left: Mapped[int] = mapped_column(Integer, server_default=text("3"))


class DisabledTrackFolder(Base):
    """Exact parent paths, independent of track IDs and scan lifetimes."""

    __tablename__ = "disabled_track_folders"

    path: Mapped[str] = mapped_column(Text, primary_key=True)


def hidden_track():
    """Match only the exact parent of a mounted file or S3 key."""
    # The server may index native Windows paths or POSIX mounts and S3 keys.
    parent = func.regexp_replace(Track.file_path, r"/[^/]*$|\\[^/\\]*$", "")
    return parent.in_(select(DisabledTrackFolder.path))


class StorageSetting(Base):
    """Persists S3 / Cloudflare R2 secondary storage settings in PostgreSQL."""

    __tablename__ = "storage_settings"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default="default")
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    provider_name: Mapped[str] = mapped_column(String(64), default="s3", server_default="s3")
    endpoint_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    region: Mapped[str] = mapped_column(String(64), default="auto", server_default="auto")
    bucket: Mapped[str | None] = mapped_column(String(255), nullable=True)
    access_key_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    secret_access_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    key_prefix: Mapped[str] = mapped_column(String(255), default="music/", server_default="music/")
    force_path_style: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("false"),
    )
    public_base_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


_settings = get_settings()
engine = create_engine(
    _settings.database_url,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """Yield a SQLAlchemy session for FastAPI dependency injection."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _evolve_tracks_columns(conn: Connection) -> None:
    """Safely add secondary S3 storage columns to existing tracks tables."""
    conn.execute(
        text(
            """
            ALTER TABLE tracks
            ADD COLUMN IF NOT EXISTS storage_backend VARCHAR(16) NOT NULL DEFAULT 'local',
            ADD COLUMN IF NOT EXISTS s3_bucket VARCHAR(255),
            ADD COLUMN IF NOT EXISTS s3_key TEXT,
            ADD COLUMN IF NOT EXISTS content_type VARCHAR(128);
            """
        )
    )
    conn.execute(
        text(
            "CREATE INDEX IF NOT EXISTS ix_tracks_storage_backend ON tracks (storage_backend);"
        )
    )


def ensure_realtime_triggers(conn: Connection) -> None:
    """Install idempotent PostgreSQL LISTEN/NOTIFY triggers for realtime database sync."""
    conn.execute(text("SELECT pg_advisory_xact_lock(88421001);"))
    conn.execute(
        text(
            """
            CREATE OR REPLACE FUNCTION mirelune_notify_db_change() RETURNS trigger AS $$
            DECLARE
                row_id text;
                payload jsonb;
            BEGIN
                IF TG_LEVEL = 'ROW' THEN
                    IF TG_OP = 'DELETE' THEN
                        row_id := to_jsonb(OLD)->>'id';
                    ELSE
                        row_id := to_jsonb(NEW)->>'id';
                    END IF;
                    payload := jsonb_build_object(
                        'table', TG_TABLE_NAME,
                        'op', TG_OP,
                        'id', row_id,
                        'ts', extract(epoch from now())
                    );
                ELSE
                    payload := jsonb_build_object(
                        'table', TG_TABLE_NAME,
                        'op', TG_OP,
                        'ts', extract(epoch from now())
                    );
                END IF;
                PERFORM pg_notify('mirelune_db_changes', payload::text);
                RETURN NULL;
            END;
            $$ LANGUAGE plpgsql;
            """
        )
    )

    # Statement-level trigger on tracks prevents flooding WS clients during bulk indexing batches.
    conn.execute(text("DROP TRIGGER IF EXISTS trg_mirelune_tracks_notify ON tracks;"))
    conn.execute(
        text(
            """
            CREATE TRIGGER trg_mirelune_tracks_notify
            AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON tracks
            FOR EACH STATEMENT EXECUTE FUNCTION mirelune_notify_db_change();
            """
        )
    )

    # Do not broadcast actual folder names to unauthenticated subscribers.
    conn.execute(text("DROP TRIGGER IF EXISTS trg_folder_visibility ON disabled_track_folders;"))
    conn.execute(
        text(
            """
            CREATE TRIGGER trg_folder_visibility
            AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON disabled_track_folders
            FOR EACH STATEMENT EXECUTE FUNCTION mirelune_notify_db_change();
            """
        )
    )

    for tbl in ("scan_jobs", "storage_settings"):
        conn.execute(text(f"DROP TRIGGER IF EXISTS trg_mirelune_{tbl}_notify ON {tbl};"))
        conn.execute(
            text(
                f"""
                CREATE TRIGGER trg_mirelune_{tbl}_notify
                AFTER INSERT OR UPDATE OR DELETE ON {tbl}
                FOR EACH ROW EXECUTE FUNCTION mirelune_notify_db_change();
                """
            )
        )
        conn.execute(text(f"DROP TRIGGER IF EXISTS trg_mirelune_{tbl}_truncate ON {tbl};"))
        conn.execute(
            text(
                f"""
                CREATE TRIGGER trg_mirelune_{tbl}_truncate
                AFTER TRUNCATE ON {tbl}
                FOR EACH STATEMENT EXECUTE FUNCTION mirelune_notify_db_change();
                """
            )
        )

    # Attach trigger to Better Auth "user" table if Prisma has pushed it yet.
    has_user_table = conn.execute(
        text("SELECT to_regclass('public.\"user\"') IS NOT NULL;")
    ).scalar()
    if has_user_table:
        conn.execute(text('DROP TRIGGER IF EXISTS trg_mirelune_user_notify ON "user";'))
        conn.execute(
            text(
                """
                CREATE TRIGGER trg_mirelune_user_notify
                AFTER INSERT OR UPDATE OR DELETE ON "user"
                FOR EACH ROW EXECUTE FUNCTION mirelune_notify_db_change();
                """
            )
        )


def init_db_with_retry(max_attempts: int = 12, delay_seconds: float = 2.0) -> None:
    """Create database tables with automatic backoff while PostgreSQL starts up."""
    last_error: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.begin() as conn:
                conn.execute(text("SELECT 1"))
            Base.metadata.create_all(bind=engine)
            with engine.begin() as conn:
                conn.execute(text("""
                    ALTER TABLE track_deletion_grants
                    ADD COLUMN IF NOT EXISTS phone BOOLEAN NOT NULL DEFAULT true,
                    ADD COLUMN IF NOT EXISTS attempts_left INTEGER NOT NULL DEFAULT 3
                """))
                _evolve_tracks_columns(conn)
                ensure_realtime_triggers(conn)
            logger.info("PostgreSQL schema and realtime triggers ready on attempt %d", attempt)
            return
        except Exception as exc:
            last_error = exc
            logger.warning(
                "Waiting for PostgreSQL (%s:%s), attempt %d/%d: %s",
                _settings.postgres_host,
                _settings.postgres_port,
                attempt,
                max_attempts,
                exc,
            )
            if attempt < max_attempts:
                time.sleep(delay_seconds)
    raise RuntimeError(f"Failed to initialize PostgreSQL after {max_attempts} attempts: {last_error}")
