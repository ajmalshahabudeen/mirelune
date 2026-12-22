# `apps/admin` Documentation

This folder houses the **Mirelune Admin** control plane (Next.js 16.5.1), its Kiri/Docker container orchestration files, Better Auth authentication & user approval portal, and the Python FastAPI + Dramatiq music-indexing backend.

## Upload songs

Open **Settings → Upload songs** or **Music library → Upload songs**. Choose multiple audio files or a folder on your computer. Add more files, adjust the selection, and select a writable destination. Local uploads go into `Mirelune Uploads` on the selected drive or storage volume. An active S3/R2 destination uses its configured prefix. Drives report free and total space. The S3 view reports indexed bytes when the provider has no capacity figure.

## Indexed folders and playback

Open **Settings → Folders** to search the complete index and switch individual directories on or off. Each directory counts its direct songs. Subfolders, drives and S3 prefixes have separate switches. The authenticated `/api/admin/folders` route saves disabled paths in PostgreSQL, so new songs in a disabled folder stay hidden after rescans. Switching a folder back on restores access without rebuilding the index.

On Windows, connect removable music drives before starting the server. If a drive was connected after Kiri started and its songs return HTTP 404, run `mirelune-server-start.bat --no-build`. The launcher mounts the drives in WSL, compares their filesystem IDs with the API and worker containers, and restarts a service if its drive bindings are stale. There is no need to purge the index.

## Delete songs

Open **Music Library** to delete a single server file or select multiple rows on the current page. **Remove from Index** keeps the audio file and allows a later scan to restore its entry. **Delete file** removes the file from the server drive or cloud storage for all listeners. Device copies stay on their owners’ phones.

**Phone deletion code** authorizes one mobile batch. Each code uses the digits 1 through 6 once in random order. It expires after five minutes or three incorrect attempts. Generating another phone code replaces the previous one. Share it only with someone authorized to delete server files.

**Deleted songs** lists successful server deletions with the song name, storage path, deletion date and time, and duration. Search by song or location. Times use the browser’s time zone.

## Ports & Network Isolation

| Service | Host Exposure | Container / Internal Port | Network(s) | Purpose |
| --- | --- | --- | --- | --- |
| `admin` (Next.js) | `38466` (`localhost:38466`) | `38466` | `mirelune_internal`, `mirelune_edge` | Protected Admin UI (`/dashboard/**`), Better Auth API (`/api/auth/**`), & `/api/backend/*` proxy |
| `api` (FastAPI) | `38468` (`localhost:38468`) | `38468` | `mirelune_internal`, `mirelune_edge` | Public API for other Mirelune apps, drive inspection, scan dispatch, track queries, streaming |
| `postgres` (PostgreSQL 17) | `127.0.0.1:5067` (loopback-only) | `5067` | `mirelune_internal`, `mirelune_edge` | Stores Better Auth models + `scan_jobs` and `tracks` |
| `redis` (Redis 7) | None (Internal only) | `6367` | `mirelune_internal` (`internal: true`) | Dramatiq broker queue and live scan snapshots |
| `worker` (Dramatiq) | None (Internal only) | — | `mirelune_internal` (`internal: true`) | Background multi-drive audio scanner & `mutagen` metadata indexer |

## Files & Purposes

- `package.json`: Configures Next.js `admin` scripts on custom port `38466` and links `@workspace/auth`, `@workspace/db`, `@workspace/mail`, `@workspace/ui`, `@phosphor-icons/react`, `@tanstack/react-table`, `partysocket`, `react-aria-components`, `sonner`, and `next-themes`.
- `next.config.ts`: Enables `output: "standalone"`, `outputFileTracingRoot`, `transpilePackages` (`@workspace/auth`, `@workspace/db`, `@workspace/mail`, `@workspace/ui`), `serverExternalPackages` (`pg`, `@prisma/adapter-pg`, `nodemailer`), `cacheComponents`, `partialPrefetching`, `turbopack`, `experimental.agentFeedback`, and `experimental.proxyClientMaxBodySize: "512mb"`.
- `app/globals.css` & `app/layout.tsx`: Imports `@workspace/ui/globals.css` OKLCH design tokens, configures `Manrope` and `Geist_Mono` fonts via `@workspace/ui/lib/utils` (`cn`), registers `public/logo.png` / icon metadata, mounts `components/theme-provider.tsx`, and renders `<Toaster />`.
- `components/theme-provider.tsx`, `components/theme-toggle.tsx`, `components/loading-screen.tsx`, `components/mirelune-logo.tsx`: Shared theme provider, light/dark toggle button, full-screen/inline spinner fallback, and branded `<MireluneLogo />` (`public/logo.png`).
- `components/data-table.tsx`: Reusable React Aria `<Table>` + `@tanstack/react-table` v9 `<DataTable>` (`DataTableColumnHeader`, `DataTableViewOptions`) supporting sorting, global filtering, column visibility toggles, row selection, and pagination with `@workspace/ui/components/select`; isolates rendered headers and cells from React Aria's table `CheckboxContext`/`CheckboxFieldContext` (`selection` slot) using `<Provider>` null overrides so TanStack-managed checkboxes never throw slot errors.
- `Dockerfile`: Multi-stage `node:22-alpine` + `oven/bun:1.3.14-alpine` build installing dependencies with Bun, generating the Prisma 7 client (`bun run db:generate`), building `admin` (`bun run build --filter=admin`), and running `.next/standalone/apps/admin/server.js` on port `38466`.
- `compose.yaml`: Kiri-compatible Compose stack (`mirelune-admin`) keeping `redis` and `worker` isolated on `mirelune_internal`, binding `postgres` loopback-only on `127.0.0.1:5067`, and publishing `admin` (`38466`) and `api` (`38468`) on `mirelune_edge`. The `redis` service runs a pre-start multi-part AOF self-healing check (`redis-check-aof` on `/data/appendonlydir/appendonly.aof.manifest`): on corruption, it atomically refreshes `/data/appendonlydir.bak`, repairs via `yes y 2>/dev/null | redis-check-aof --fix`, re-verifies the manifest (failing loudly with the backup preserved if unrecoverable), and then executes `/usr/local/bin/docker-entrypoint.sh redis-server` to drop privileges cleanly to `redis`.
- `compose.override.yaml` *(auto-generated, gitignored)*: Dynamically generated on startup by `mirelune-server-start.bat` / `mirelune-server-start.sh` to mount all physically connected drives (`C:\`, `D:\`, `E:\`, `F:\`, etc.) as `:rw` under `/drives/<letter>` into `api` and `worker`.
- `.env.example` / `.env`: Placeholder template (no real credentials) and local runtime env covering Kiri flags, ports, `DATABASE_URL`, `BETTER_AUTH_*`, optional Google OAuth, and `SMTP_*`.
- `components/realtime-provider.tsx` & `app/api/realtime/config/route.ts`: Shared `partysocket/ws` (`ReconnectingWebSocket`) React context mounted in `components/dashboard-shell.tsx` connecting to FastAPI `WS /ws?client=admin`, maintaining live presence, event feed, and instant subscriptions across dashboard views.
- `proxy.ts`: Next.js 16 Proxy enforcing session cookie checks across `/`, `/dashboard/**`, `/api/backend/**`, and `/api/admin/**` while bypassing `/api/backend/api/tracks/upload` body buffering (still auth-checked in the route handler) and keeping `/login`, `/register`, `/forgot-password`, `/reset-password`, `/api/auth/**`, and `/api/health` public.
- `lib/auth-dal.ts`: Server Data Access Layer validating active unbanned user sessions (`getCurrentUserSession` for any non-banned mobile/web listener, `getCurrentAdminSession` & `requireAdminSession` requiring `role: "admin"`) against PostgreSQL, plus reading bootstrap status (`getAuthBootstrapStatus`).
- `lib/cors.ts`: Shared CORS origin validator and header injector used across `/api/auth/**` and `/api/library/**` for Expo Web (`8081`), configured Admin origins, `*.kiri.local`, and RFC1918 LAN ports.
- `lib/library-sync.ts` & `app/api/library/sync/route.ts`: Authenticated (`GET`/`POST`/`OPTIONS`) cross-device sync endpoint reconciling user liked songs and playlists (`user_liked_tracks`, `user_playlists`, `user_playlist_tracks`) using LWW timestamps, soft-delete tombstones, pre-login playlist name deduplication, cross-source track matching & purge self-healing against `tracks`, and PostgreSQL `pg_notify` realtime multi-device broadcasts.
- `app/page.tsx`: Root redirect entry sending authenticated admins to `/dashboard` and unauthenticated visitors to `/register` (if `0` users) or `/login`.
- `app/api/auth/[...all]/route.ts`: Better Auth catch-all handler exported via `@workspace/auth/next-js` with CORS headers and `OPTIONS` preflight support for local Expo Web and configured Admin origins.
- `app/api/admin/users/route.ts`: Protected admin API (`GET`/`POST`) to list users, approve pending accounts (`unban` + `role: "admin"`), revoke/delete users, and create admins directly.
- `app/api/backend/[...path]/route.ts`: Protected server-side streaming/HTTP-Range and multipart upload (`duplex: "half"`) proxy forwarding `/api/backend/*` requests to FastAPI only for authenticated `admin` sessions.
- `app/api/health/route.ts`: Dynamic container health endpoint (`await connection()`) on `GET /api/health`, also reporting `googleOAuthEnabled` (`boolean`) for mobile auth discovery.
- `app/login/page.tsx`, `app/register/page.tsx`, `app/forgot-password/page.tsx`, `app/reset-password/page.tsx`: Auth UI pages backed by `components/auth/*` (`auth-shell.tsx`, `login-form.tsx`, `register-form.tsx`, `forgot-password-form.tsx`, `reset-password-form.tsx`) styled strictly with `@workspace/ui` primitives (`Card`, `Field`, `Input`, `InputOTP`, `Button`, `Alert`, `Separator`) and semantic CSS tokens.
- `app/dashboard/layout.tsx`, `app/dashboard/page.tsx`, `app/dashboard/music/page.tsx`, `app/dashboard/users/page.tsx`, `app/dashboard/settings/page.tsx`, `app/dashboard/security/page.tsx`: Protected dashboard shell (`components/dashboard-shell.tsx` using `@workspace/ui/components/sidebar`, `RealtimeProvider`, `@workspace/ui` `LinkButton` live WS indicator, breadcrumbs, `<MireluneLogo />`, and React Aria `RouterProvider`). All dashboard views standardize on `@workspace/ui` primitives (`Card`/`CardAction`, `Field`/`FieldGroup`/`FieldLabel` toggle rows with standalone `Switch`, `Select`, `InputGroup`, `Item`/`ItemGroup`, `ScrollArea`, `CodeBlock`, `Empty`, `Kbd`, `Tabs`, `Dialog`, `AlertDialog`, and `LinkButton`):
  - `components/admin-dashboard.tsx`: Realtime drive/S3 scanner overview and scan history feed (`ItemGroup`/`Item`, `Empty`, `Kbd`, `LinkButton`).
  - `components/music-library.tsx`: Indexed track explorer, `@workspace/ui` `Select` storage/drive/format filters, S3/R2 upload dialog (`ScrollArea` + `ItemGroup`), and HTTP Range streaming player.
  - `components/users-manager.tsx`: Realtime user approval and role management table (`InputGroup` search, `Select` status filter distinguishing `Approved Admins`, `App Users`, and `Pending Approval`, `Checkbox slot={null}` row/page selection, `DataTable`).
  - `components/settings-page.tsx`: URL-synced Server Settings (`useSearchParams` + `Tabs`) for scoped Purge & Re-Index, S3/R2 secondary storage configuration & connection testing, and Realtime WebSocket event monitoring (`CodeBlock`, `ScrollArea`, `Empty`).
  - `components/security-settings.tsx`: Administrator password, WebAuthn passkeys, and 2FA TOTP/backup-code setup (`Field`, `CodeBlock`, `Kbd`).
- `mirelune-server-start.bat`, `scripts/mirelune-server-start.ps1`, `mirelune-server-start.sh`: One-click launchers with colored tags, persistent logs, auto-retries, Kiri recovery, WSL2 `drvfs` drive mounting, and automatic `prisma db push` sync.
- `backend/`: FastAPI + Dramatiq Python service (see `backend/docs.md`).
