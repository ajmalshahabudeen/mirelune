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

    better_auth_secret: str = "replace-with-local-better-auth-secret-32chars"
    settings_encryption_key: str = ""

    # Optional .env fallback for S3 / Cloudflare R2 secondary storage (DB settings take precedence)
    s3_enabled: bool = False
    s3_provider_name: str = "Cloudflare R2"
    s3_endpoint_url: str = ""
    s3_region: str = "auto"
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_key_prefix: str = "music/"
    s3_force_path_style: bool = False
    s3_public_base_url: str = ""

    ws_heartbeat_seconds: int = 25
    realtime_event_history_limit: int = 100
    upload_max_size_mb: int = 512

    audio_extensions_csv: str = ".mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.wma,.alac,.aiff"
    scan_exclude_dirs_csv: str = (
        "$recycle.bin,system volume information,$winreagent,$sysreset,"
        "$windows.~bt,$windows.~ws,$getcurrent,windows,windows.old,"
        "program files,program files (x86),program files (arm),programdata,"
        "programs,programw6432,recovery,perflogs,msocache,appdata,"
        "application data,local settings,windowsapps,wpsystem,winsxs,"
        "system32,syswow64,onedrivetemp,node_modules,.git,.next,.turbo,"
        "__pycache__,.venv,venv,.conda,site-packages,miniconda3,anaconda3,"
        ".cache,.local,.config,.cargo,.rustup,.npm,.bun,.gradle,.m2,"
        ".pyenv,.nvm,.vscode,.cursor,.gemini,lost+found,.trash,.trash-1000,"
        "@eadir,#recycle,.snapshots"
    )
    scan_root_exclude_dirs_csv: str = (
        "usr,var,etc,bin,sbin,lib,lib64,lib32,libx32,proc,sys,dev,run,"
        "boot,efi,snap,tmp,opt,srv,nix,root,mnt,media,cdrom,drivers,"
        "config.msi,documents and settings,intel,amd,nvidia"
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
        """Return normalized lowercase directory names always skipped by default."""
        return frozenset(
            name.strip().lower()
            for name in self.scan_exclude_dirs_csv.split(",")
            if name.strip()
        )

    @property
    def scan_root_exclude_dirs(self) -> frozenset[str]:
        """Return lowercase OS root system folders skipped at drive/root level."""
        return frozenset(
            name.strip().lower()
            for name in self.scan_root_exclude_dirs_csv.split(",")
            if name.strip()
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
