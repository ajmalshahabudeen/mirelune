# `packages/db` (`@workspace/db`) Documentation

Shared Prisma 7 + PostgreSQL client package connected to the Mirelune Docker PostgreSQL database (`127.0.0.1:5067` loopback from host, `postgres:5067` inside Kiri Compose).

## Files & Purposes

- `package.json`: Defines Prisma 7 CLI scripts (`db:generate`, `db:push`, `db:pull`, `db:studio`, `auth:generate`) running Prisma via `node ./node_modules/prisma/build/index.js --config prisma7.config.ts` to avoid Windows Bun schema-engine crashes.
- `prisma7.config.ts`: Prisma 7 config loading `.env` and targeting `prisma/schema.prisma`.
- `prisma/schema.prisma`: PostgreSQL `public` schema defining Better Auth tables (`User`, `Session`, `Account`, `Verification`, `Passkey`, `Organization`, `Member`, `Invitation`, `TwoFactor`), cross-device user library sync tables (`UserLikedTrack` / `user_liked_tracks`, `SyncedPlaylist` / `user_playlists`, `SyncedPlaylistTrack` / `user_playlist_tracks` with soft-delete tombstones and canonical track snapshots), and Mirelune backend tables (`ScanJob` / `scan_jobs`, `Track` / `tracks` with `storage_backend`, `s3_bucket`, `s3_key`, `content_type`, and `StorageSetting` / `storage_settings` for S3/R2 configuration) so `db push` preserves indexed music, user likes/playlists, and storage settings data.
- `index.ts`: Exports singleton `prisma` (`PrismaClient` with `PrismaPg` adapter and build-time fallback URL).
- `generated/prisma/`: Auto-generated Prisma 7 client output.
- `.env` / `.env.example`: Local Postgres loopback connection config (`127.0.0.1:5067`) and placeholder template.
