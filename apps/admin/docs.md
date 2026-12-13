# `apps/admin` Documentation

This folder houses the **Mirelune Admin** control plane (Next.js 16.5.1), its Kiri/Docker container orchestration files, and the Python FastAPI + Dramatiq music-indexing backend.

## Ports & Network Isolation

| Service | Host Exposure | Container / Internal Port | Network(s) | Purpose |
| --- | --- | --- | --- | --- |
| `admin` (Next.js) | `38466` (`localhost:38466`) | `38466` | `mirelune_internal`, `mirelune_edge` | Admin web dashboard & `/api/backend/*` proxy |
| `api` (FastAPI) | `38468` (`localhost:38468`) | `38468` | `mirelune_internal`, `mirelune_edge` | Public API for other Mirelune apps, drive inspection, scan dispatch, track queries, streaming |
| `postgres` (PostgreSQL 17) | None (Internal only) | `5067` | `mirelune_internal` (`internal: true`) | Stores `scan_jobs` and indexed `tracks` |
| `redis` (Redis 7) | None (Internal only) | `6367` | `mirelune_internal` (`internal: true`) | Dramatiq broker queue and live scan snapshots |
| `worker` (Dramatiq) | None (Internal only) | — | `mirelune_internal` (`internal: true`) | Background multi-drive audio scanner & `mutagen` metadata indexer |

## Files & Purposes

- `package.json`: Configures Next.js `admin` scripts on custom port `38466` (`next dev -p 38466`, `next start -p 38466`), updated from the `create-next-app` scaffold.
- `next.config.ts`: Enables `output: "standalone"` and monorepo `outputFileTracingRoot` alongside `cacheComponents`, `partialPrefetching`, `turbopack`, and `experimental.agentFeedback`.
- `Dockerfile`: Multi-stage `node:22-alpine` + `oven/bun:1.3.14-alpine` build that installs monorepo workspace dependencies with `bun install --frozen-lockfile || bun install --no-save`, builds `admin` via `bun run build --filter=admin`, and runs `.next/standalone/apps/admin/server.js` on port `38466`.
- `compose.yaml`: Kiri-compatible Docker Compose stack (`mirelune-admin`) isolating `postgres`, `redis`, and `worker` on `mirelune_internal` (`internal: true`, no host ports) while exposing `admin` (`38466`) and `api` (`38468`) via `mirelune_edge`.
- `compose.override.yaml` *(auto-generated, gitignored)*: Dynamically generated on startup by `mirelune-server-start.bat` / `mirelune-server-start.sh` to mount all physically connected drives (`C:\`, `D:\`, `E:\`, `F:\`, etc.) as `:rw` under `/drives/<letter>` into `api` and `worker`.
- `.env.example` / `.env`: Environment configuration including `COMPOSE_CONVERT_WINDOWS_PATHS=1`, `COMPOSE_BAKE=false`, `KIRI_NATIVE_BUILD=1`, exposed ports (`38466`, `38468`), and internal network ports (`5067`, `6367`).
- `.gitignore`: Updated to exclude runtime `.env`, `compose.override.yaml`, `logs/`, and Python caches while keeping `.env.example`.
- `mirelune-server-start.bat`: Windows one-click launcher wrapping `scripts/mirelune-server-start.ps1` using `%SystemRoot%\System32\findstr.exe` for safe pause handling when double-clicked.
- `scripts/mirelune-server-start.ps1`: Resilient PowerShell orchestrator with ANSI colored tags, persistent logs (`logs/`), `try/catch/finally`, Kiri engine/context auto-recovery, WSL2 `drvfs` mounting for fixed & removable drives, exposed port conflict checks (`38466`, `38468`), `kiri build` (Forge) + Compose retries, proxy-bypassing localhost HTTP health checks, and service auto-restart.
- `mirelune-server-start.sh`: Cross-platform Bash launcher (Git Bash/WSL/Linux/macOS) with `trap` error handling, colored tags, drive discovery, auto-retries, and log files.
- `app/layout.tsx`: Root layout setting Mirelune Admin metadata and fonts.
- `app/page.tsx`: Entry page rendering `AdminDashboard`.
- `app/api/health/route.ts`: Dynamic container health endpoint (`await connection()`) on `GET /api/health`.
- `app/api/backend/[...path]/route.ts`: Server-side streaming/HTTP-Range proxy forwarding `/api/backend/*` requests to `INTERNAL_API_URL` (`http://api:38468` in Compose).
- `components/admin-dashboard.tsx`: Client dashboard showing exposed/internal service health, connected drives (`RW`/`RO`, free/total space), Dramatiq scan triggers, job status, and searchable track list with inline audio streaming.
- `backend/`: FastAPI + Dramatiq Python service (see `backend/docs.md`).
