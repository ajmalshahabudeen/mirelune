"""PostgreSQL database models, engine setup, and resilient initialization."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Iterator

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    create_engine,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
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


class Track(Base):
    """Represents a music file discovered on a connected drive or storage volume."""

    __tablename__ = "tracks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_path: Mapped[str] = mapped_column(Text, unique=True, index=True)
    drive_key: Mapped[str] = mapped_column(String(32), index=True)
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


def init_db_with_retry(max_attempts: int = 12, delay_seconds: float = 2.0) -> None:
    """Create database tables with automatic backoff while PostgreSQL starts up."""
    last_error: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.begin() as conn:
                conn.execute(text("SELECT 1"))
            Base.metadata.create_all(bind=engine)
            logger.info("PostgreSQL schema ready on attempt %d", attempt)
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
