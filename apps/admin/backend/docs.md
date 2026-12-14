# `apps/admin/backend` Documentation

This folder contains the Python **FastAPI** and **Dramatiq** backend for **Mirelune Admin**, responsible for inspecting mounted host drives, scanning audio files in background worker processes, indexing metadata into PostgreSQL (`5067`), caching live progress in Redis (`6367`), and streaming tracks with HTTP byte-range support.

## Audio uploads

`GET /api/drives` returns an `upload_path` for eligible destinations. Send the selected drive key as `destination` with multipart `files` to `POST /api/tracks/upload`. Omitting the key keeps the original S3 behavior. The API resolves local keys against the current mounts and creates files exclusively inside `Mirelune Uploads`. Successful files are indexed immediately. Partial responses list successes and errors separately.

Like the existing mobile upload endpoint, drive uploads are accessible to clients that can reach FastAPI. Restrict access to trusted clients when exposing the API outside your LAN.

Run the isolated upload tests from the admin directory with `Get-Content -Raw backend/tests/test_uploads.py | docker compose run --rm --no-deps -T api python - -v`.

## Folder visibility

`disabled_track_folders` holds exact parent paths for local files and S3 keys. The scanner keeps indexing all folders. PostgreSQL notifies connected clients when the set changes. Track queries apply visibility before searching, sorting and pagination. Stream requests for hidden tracks return 404. Clients that cache playlists can request `include_hidden_ids=true` on the first page to filter saved entries without deleting them.

To run the PostgreSQL integration tests from the admin directory in PowerShell, use `Get-Content -Raw backend/tests/test_folders.py | docker compose run --rm --no-deps -T api python - -v` with the current backend image. Tests create session-local tables and use temporary audio data.

## Files & Purposes

- `Dockerfile`: Builds a `python:3.12-slim` image with `curl`, `libpq5`, `procps`, and `requirements.txt` (using temporary OpenSSL `Groups = X25519:P-256` during `pip install` to avoid TLS 1.3 handshake timeouts on PPPoE/middlebox networks), exposing port `38468` and creating `/drives` and `/storage`.
- `.dockerignore`: Excludes local Python caches, virtual environments, `.env`, and `logs/` from the Docker build context.
- `requirements.txt`: Pins `fastapi`, `uvicorn[standard]`, `websockets`, `dramatiq[redis]`, `redis`, `sqlalchemy`, `psycopg[binary]`, `pydantic-settings`, `mutagen`, `boto3`, `cryptography`, and `python-multipart`.
- `app/__init__.py`: Marks `app` as a Python package.
- `app/config.py`: `Settings` (`pydantic-settings`) holding custom ports (`38468`, `5067`, `6367`), database/Redis URLs, `/drives` & `/storage` roots, optional `.env` S3/R2 fallback credentials, encryption secret key, upload max size, WS heartbeat settings, supported audio extensions, and OS directory exclusions.
- `app/db.py`: SQLAlchemy ORM models (`ScanJob`, `Track` with `storage_backend`/`s3_bucket`/`s3_key`/`content_type`, `StorageSetting` for DB-persisted S3/R2 config), column-evolution migrations, PostgreSQL `LISTEN/NOTIFY` trigger setup (`mirelune_notify_db_change`), connection engine (`psycopg`), FastAPI `get_db` dependency, and `init_db_with_retry()`.
- `app/realtime.py`: `publish_event()` (Redis Pub/Sub publisher) and `RealtimeHub` (FastAPI `WS /ws` connection manager subscribing to Redis `mirelune:events` and PostgreSQL `LISTEN mirelune_db_changes`, including conditional attachment to Better Auth `"user"` table).
- `app/s3_storage.py`: `boto3` S3 / Cloudflare R2 / MinIO storage adapter with Fernet secret encryption (`cryptography`), DB-over-`.env` config resolution, connection test, collision-safe key builder, upload/delete/list/temp-download helpers, and streaming chunk iterator.
- `app/drives.py`: `discover_mounted_drives()` and `append_s3_drive_info()` helpers inspecting `/drives/*`, `/storage`, and active S3/R2 storage usage.
- `app/scanner.py`: `extract_audio_tags()` / `extract_audio_metadata()` (`mutagen` tag parser) and `scan_directories()` (`os.scandir` DFS stack skipping Windows, Program, Linux OS folders, and symlinks).
- `app/tasks.py`: Configures Dramatiq `RedisBroker`, Redis snapshot cleanup (`clear_scan_snapshots`), and `scan_drives_task` to batch-upsert local and S3/R2 tracks into PostgreSQL and publish live progress snapshots + WebSocket events via Redis Pub/Sub.
- `app/main.py`: FastAPI entrypoint exposing `WS /ws`, `/health`, `/api/realtime/status`, `/api/drives`, `/api/settings/storage` (`GET`/`PUT`/`POST /test`), `POST /api/scans`, `GET /api/scans`, `GET /api/scans/{job_id}`, `POST /api/tracks/purge`, `POST /api/tracks/upload`, `GET /api/tracks`, `DELETE /api/tracks/{track_id}`, and `GET /api/tracks/{track_id}/stream` (HTTP `206` byte-range streaming for both local disk and S3/R2).
