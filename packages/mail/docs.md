# `packages/mail` (`@workspace/mail`) Documentation

Shared Nodemailer + React Email package for Mirelune transactional notifications (OTP codes, password resets, organization/workspace invites, and communications).

## Files & Purposes

- `package.json`: Package manifest depending on `nodemailer`, `@react-email/components`, `dotenv`, and `react`.
- `index.ts`: Creates Nodemailer SMTP transport strictly from `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` environment variables and exports `sendEmail()`.
- `render.ts`: Renders React Email JSX templates to static HTML via `react-dom/server`.
- `templates/forget-password.tsx`, `templates/org-invite.tsx`, `templates/workspace-invite.tsx`, `templates/communication.tsx`: Mirelune-branded email templates.
- `.env` / `.env.example`: SMTP runtime credentials and placeholder-only template.
