# `packages/auth` (`@workspace/auth`) Documentation

Shared Better Auth configuration and React client used by Mirelune apps (`apps/admin`).

## Files & Purposes

- `package.json`: Workspace package `@workspace/auth` depending on `better-auth`, `@better-auth/passkey`, `@workspace/db`, and `@workspace/mail`, exporting `.`, `./client`, `./auth`, `./cookies`, and `./next-js`.
- `index.ts`: Re-exports `auth` (`./auth.ts`) and `authClient` (`./auth-client.ts`).
- `cookies.ts`: Re-exports `getSessionCookie` from `better-auth/cookies` so apps do not depend on `better-auth` directly.
- `next-js.ts`: Re-exports `toNextJsHandler` from `better-auth/next-js` for Next.js API route handlers.
- `auth.ts`: Server Better Auth instance backed by PostgreSQL via Prisma (`@workspace/db`) and SMTP email delivery via `@workspace/mail`. Enables email/password (`autoSignIn: false`), conditional Google OAuth, `admin`, `passkey`, `username`, `organization`, `twoFactor`, `lastLoginMethod`, `haveIBeenPwned`, `emailOTP`, and `nextCookies`. Enforces first-user auto-admin bootstrap and pending-approval gating (`banned: true`, `role: "user"`) for subsequent public sign-ups plus admin-only session creation.
- `auth-client.ts`: Client-side Better Auth React client with matching client plugins and dynamic browser origin resolution.
- `.env` / `.env.example`: Environment config and placeholder template for Better Auth secret/URL and optional Google OAuth keys.
