# `packages/auth` (`@workspace/auth`) Documentation

Shared Better Auth configuration and React client used by Mirelune apps (`apps/admin`).

## Files & Purposes

- `package.json`: Workspace package `@workspace/auth` depending on `better-auth`, `@better-auth/expo`, `@better-auth/passkey`, `@workspace/db`, and `@workspace/mail`, exporting `.`, `./client`, `./auth`, `./cookies`, and `./next-js`.
- `index.ts`: Re-exports `auth` (`./auth.ts`) and `authClient` (`./auth-client.ts`).
- `cookies.ts`: Re-exports `getSessionCookie` from `better-auth/cookies` so apps do not depend on `better-auth` directly.
- `next-js.ts`: Re-exports `toNextJsHandler` from `better-auth/next-js` for Next.js API route handlers.
- `auth.ts`: Server Better Auth instance backed by PostgreSQL via Prisma (`@workspace/db`) and SMTP email delivery via `@workspace/mail`. Enables email/password (`autoSignIn: false`), conditional Google OAuth, `expo()` (`@better-auth/expo`), `admin`, `passkey`, `username`, `organization`, `twoFactor`, `lastLoginMethod`, `haveIBeenPwned`, `emailOTP`, and `nextCookies`. Trusts private LAN hosts on the admin port and Expo schemes (`mirelune://`, `exp://`). Marks Expo/mobile sign-ups (including Google OAuth via `addOAuthServerContext` / `getOAuthState`) to create active normal listener accounts (`role: "user"`, `banned: false`) even if zero users exist, prevents non-admin (`role !== "admin"`) users from creating Admin Web sessions while permitting any non-banned user (normal users or admins) to sign in from the mobile app, and preserves first-user auto-admin + pending-approval gating (`banned: true`) for Admin Web sign-ups.
- `auth-client.ts`: Client-side Better Auth React client with matching client plugins and dynamic browser origin resolution.
- `auth.test.ts`: Bun unit tests verifying trusted proxy/LAN/Expo origins, host validation, normal mobile user creation, admin panel role gating, and mobile access for both normal users and admins.
- `.env` / `.env.example`: Environment config and placeholder template for Better Auth secret/URL and optional Google OAuth keys.
