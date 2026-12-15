# Contributing to Mirelune

You can help by testing a phone on a different network, improving the setup guide, fixing a bug, or proposing a feature. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- [Search existing issues](https://github.com/ajmalshahabudeen/mirelune/issues) for related work. For a substantial change, describe the use case in a [feature request](https://github.com/ajmalshahabudeen/mirelune/issues/new?template=feature_request.yml) so others can discuss the design.
- To [report a bug](https://github.com/ajmalshahabudeen/mirelune/issues/new?template=bug_report.yml), include the smallest sequence of steps that reproduces it. For playback issues, say whether the track was on the device, streamed, or saved offline.
- Send suspected vulnerabilities through the [private reporting channel](SECURITY.md).

## Set up a development workspace

Fork the repository, clone your fork, and create a branch for your change. Use Bun 1.3.14 and Node.js 22.x (22.13 or newer). Install dependencies with `bun install --frozen-lockfile` from the repository root.

| Area            | Run from the repository root            |
| --------------- | --------------------------------------- |
| Mobile          | `bun --filter mirelune start`           |
| Admin dashboard | `bun run dev --filter=admin`            |
| Web starter     | `bun run dev --filter=web`              |
| Desktop starter | `bun run dev --filter=mirelune-desktop` |

### Mobile

The [mobile guide](apps/mirelune/docs.md) covers playback, storage, and server discovery. You can test device-only playback without a server.

For a local native build, run `bunx expo run:android` in `apps/mirelune` with the Android SDK installed, or `bunx expo run:ios` on a Mac with Xcode. Rebuild after changing a native module or native configuration. Test offline saves in a native build.

### Dashboard and backend

Follow the [server setup](README.md#run-the-server) through database initialization. For dashboard development, start just the API, worker, and their dependencies, then run Next.js locally.

```sh
docker compose -f apps/admin/compose.yaml up -d --build --wait api worker
bun run dev --filter=admin
```

If the Compose dashboard is already running, use `docker compose -f apps/admin/compose.yaml stop admin` first to free port `38466`. The Next.js dev server reads `apps/admin/.env`. See the [backend guide](apps/admin/backend/docs.md) for the Python services and storage paths.

### Shared UI

Check [the shared components](packages/ui/src/components) before adding a new one. Run `bunx shadcn@latest add <component> -c apps/web` from the root, replacing `<component>` with the component name. Review the generated changes and import shared components from paths such as `@workspace/ui/components/button`.

## Check your change

Run the checks that cover your work. Add a regression test for a bug fix when possible.

| Check                        | Directory            | Command                                                    |
| ---------------------------- | -------------------- | ---------------------------------------------------------- |
| Workspace lint               | Repository root      | `bun run lint`                                             |
| Type checks where configured | Repository root      | `bun run typecheck`                                        |
| Build one app                | Repository root      | `bun run build --filter=admin` (replace `admin` as needed) |
| Mobile tests                 | `apps/mirelune`      | `bun test tests`                                           |
| Backend tests                | `apps/admin/backend` | `python -m unittest discover -s tests -v`                  |

Mobile tests start temporary servers on `127.0.0.1`. If you use a proxy, include `127.0.0.1,localhost` in `NO_PROXY`.

For backend tests, use Python 3.12 with [the backend dependencies](apps/admin/backend/requirements.txt) installed, put FFmpeg and ffprobe on your path, and point the `POSTGRES_*` settings at a development database. The [backend guide](apps/admin/backend/docs.md) also describes running individual tests with Compose.

For documentation changes, check relative links and try the edited commands. For UI changes, test the affected screens and include screenshots with private information removed.

## Open a pull request

Describe the problem, the change, and how you verified it. Link related issues and mention any setup steps, migrations, or checks you couldn't run. Keep unrelated formatting changes, local settings, credentials, and personal music files out of the diff.

Submit only work you have the right to share under the project's [MIT License](LICENSE). Preserve existing third-party notices.
