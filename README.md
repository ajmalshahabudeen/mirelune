# Mirelune

> *A reflection of sound*

**Mirelune** is a self-hosted music player and server application similar to Spotify and YouTube Music. Songs are downloaded and saved in your own storage and streamed to mobile and desktop apps, with support for both online streaming and offline local playback.

## Core Features

- **Self-Hosted Storage & Server**: Download and save your songs in your own storage, keeping full ownership and control of your music library.
- **Stream Across Devices**: Stream your saved library directly from your deployed server to your mobile and desktop apps.
- **Online & Offline Playback**:
  - **Online**: Browse and stream songs directly from your deployed Mirelune server.
  - **Offline**: Listen to songs saved locally on your device without an active connection.

## Monorepo Structure

This workspace is managed with [Turborepo](https://turbo.build/) and [Bun](https://bun.sh/).

### Apps

- [`apps/mirelune`](apps/mirelune) — Mobile app built with Expo and React Native (`expo-router`).
- [`apps/mirelune-desktop`](apps/mirelune-desktop) — Desktop app scaffold built with Next.js.
- [`apps/web`](apps/web) — Web app built with Next.js and `@workspace/ui`.
- [`apps/admin`](apps/admin) — Admin app built with Next.js.

### Packages

- [`packages/ui`](packages/ui) — Shared UI components (`@workspace/ui`) using shadcn/ui, React Aria Components, Phosphor Icons, and Tailwind CSS.
- [`packages/eslint-config`](packages/eslint-config) — Shared ESLint presets (`@workspace/eslint-config`).
- [`packages/typescript-config`](packages/typescript-config) — Shared TypeScript presets (`@workspace/typescript-config`).

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) (`1.3.14`)
- Node.js (`>=20.9.0`)

### Installation

```bash
bun install
```

### Running Apps

```bash
# Run a Next.js app in development
bun run dev --filter=web
bun run dev --filter=mirelune-desktop
bun run dev --filter=admin

# Start the Expo mobile app
bun --filter mirelune start
```

### Building, Linting & Typechecking

```bash
# Build all apps (or target one with --filter=<project-name>)
bun run build
bun run build --filter=web

# Run lint, typecheck, and formatting across the workspace
bun run lint
bun run typecheck
bun run format
```

## Shared UI Components

To add a shadcn/ui component into the shared `packages/ui` workspace from the root:

```bash
bunx shadcn@latest add button -c apps/web
```

Import components in apps configured with `@workspace/ui`:

```tsx
import { Button } from "@workspace/ui/components/button";
```
