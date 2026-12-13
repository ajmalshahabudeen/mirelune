# `apps/admin/backend` Documentation

This folder contains the Python **FastAPI** and **Dramatiq** backend for **Mirelune Admin**, responsible for inspecting mounted host drives, scanning audio files in background worker processes, indexing metadata into PostgreSQL (`5067`), caching live progress in Redis (`6367`), and streaming tracks with HTTP byte-range support.

## Files & Purposes

- `Dockerfile`: Builds a `python:3.12-slim` image with `curl`, `libpq5`, `procps`, and `requirements.txt` (using temporary OpenSSL `Groups = X25519:P-256` during `pip install` to avoid TLS 1.3 handshake timeouts on PPPoE/middlebox networks), exposing port `38468` and creating `/drives` and `/storage`.
- `.dockerignore`: Excludes local Python caches, virtual environments, `.env`, and `logs/` from the Docker build context.
- `requirements.txt`: Pins `fastapi`, `uvicorn[standard]`, `dramatiq[redis]`, `redis`, `sqlalchemy`, `psycopg[binary]`, `pydantic-settings`, and `mutagen`.
- `app/__init__.py`: Marks `app` as a Python package.
- `app/config.py`: `Settings` (`pydantic-settings`) holding custom ports (`38468`, `5067`, `6367`), database/Redis URLs, `/drives` & `/storage` roots, supported audio extensions, `scan_exclude_dirs_csv` (Windows, Programs, AppData, `site-packages`/Conda/editor caches), and `scan_root_exclude_dirs_csv` (Linux/Windows root OS directories such as `usr`, `var`, `etc`, `proc`, `sys`, `dev`, `boot`, `bin`, `lib`, `snap`, `tmp`).
- `app/db.py`: SQLAlchemy ORM models (`ScanJob`, `Track`), connection engine (`psycopg`), FastAPI `get_db` dependency, and `init_db_with_retry()` startup table initialization with backoff retries.
- `app/drives.py`: `discover_mounted_drives()` helper inspecting `/drives/*` and `/storage` for readability, writability, and disk usage (`shutil.disk_usage`).
- `app/scanner.py`: `extract_audio_metadata()` (`mutagen` tag parser with filename fallback) and `scan_directories()` (`os.scandir` DFS stack that skips Windows, Programs, Linux OS system folders, `$`-prefixed system dirs, and `PermissionError`/`OSError` entries).
- `app/tasks.py`: Configures Dramatiq `RedisBroker` (`AgeLimit`, `TimeLimit`, `ShutdownNotifications`, `Retries`, `CurrentMessage`) and defines `scan_drives_task` to batch-upsert discovered tracks into PostgreSQL and publish live progress snapshots to Redis.
- `app/main.py`: FastAPI entrypoint exposing `/health`, `/api/drives`, `POST /api/scans`, `GET /api/scans`, `GET /api/scans/{job_id}`, `GET /api/tracks` (supporting search, drive, format `ext`, sort/order, and pagination), and `GET /api/tracks/{track_id}/stream` (HTTP `206 Partial Content` range streaming).
