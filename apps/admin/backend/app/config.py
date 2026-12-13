"""Application configuration loaded from environment variables."""

from functools import lru_cache
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the Mirelune FastAPI and Dramatiq services."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Mirelune Admin API"
    api_host: str = "0.0.0.0"
    api_port: int = 38468

    postgres_host: str = "postgres"
    postgres_port: int = 5067
    postgres_user: str = "mirelune"
    postgres_password: str = "mirelune_local_dev"
    postgres_db: str = "mirelune"

    redis_host: str = "redis"
    redis_port: int = 6367
    redis_db: int = 0

    drives_root: str = "/drives"
    storage_root: str = "/storage"
    scan_batch_size: int = 100

    audio_extensions_csv: str = ".mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.wma,.alac,.aiff"
    scan_exclude_dirs_csv: str = (
        "$recycle.bin,system volume information,windows,program files,"
        "program files (x86),programdata,recovery,perflogs,$winreagent,"
        "node_modules,.git,.next,.turbo,__pycache__,appdata,.venv,venv"
    )

    @property
    def database_url(self) -> str:
        """Build the SQLAlchemy psycopg3 database URL."""
        user = quote_plus(self.postgres_user)
        password = quote_plus(self.postgres_password)
        return (
            f"postgresql+psycopg://{user}:{password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def redis_url(self) -> str:
        """Build the Redis connection URL."""
        return f"redis://{self.redis_host}:{self.redis_port}/{self.redis_db}"

    @property
    def audio_extensions(self) -> frozenset[str]:
        """Return normalized lowercase audio extensions with leading dots."""
        return frozenset(
            ext.strip().lower()
            for ext in self.audio_extensions_csv.split(",")
            if ext.strip()
        )

    @property
    def scan_exclude_dirs(self) -> frozenset[str]:
        """Return normalized lowercase directory names skipped by default."""
        return frozenset(
            name.strip().lower()
            for name in self.scan_exclude_dirs_csv.split(",")
            if name.strip()
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
