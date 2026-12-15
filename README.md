<p align="center">
  <img src="./logo.png" alt="Mirelune logo" width="160" height="160">
</p>

<h1 align="center">Mirelune</h1>

<p align="center"><em>A reflection of sound</em></p>

<p align="center">
  <a href="#run-the-server">Server setup</a> ·
  <a href="apps/mirelune/docs.md">Mobile guide</a> ·
  <a href="https://github.com/ajmalshahabudeen/mirelune/releases">Releases</a> ·
  <a href="SUPPORT.md">Help</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Mirelune is a self-hosted music server and mobile player. Browse the songs on your phone and your server in one library. Stream a track over Wi-Fi, save it for the trip home, and keep listening when the server goes offline.

## What you can do

- **Listen on your phone.** Search your library, build playlists, shuffle the queue, and control playback from the lock screen. Local songs work without a server.
- **Bring your own storage.** Upload songs from your phone or browser, index existing drives, or connect an S3-compatible bucket such as Cloudflare R2.
- **Manage your library.** Follow scans in the admin dashboard, choose which folders appear on devices, and preview tracks in the browser.

## Run the server

This setup stores uploads in a dedicated Docker volume called **Mirelune Storage**. Use Docker with Compose, [Bun 1.3.14](https://bun.sh/), and [Node.js](https://nodejs.org/) 22.x (22.13 or newer).

> [!IMPORTANT]
> Use a trusted private network. The dashboard requires a login, but the mobile API allows streaming and uploads without one. Keep the dashboard and API ports off the public internet.

### 1. Get the project

```sh
git clone https://github.com/ajmalshahabudeen/mirelune.git
cd mirelune
bun install --frozen-lockfile
```

### 2. Configure the server

Copy [`apps/admin/.env.example`](apps/admin/.env.example) to `apps/admin/.env`. If you already have a configuration, keep it and review the settings below.

- Choose a random, URL-safe `POSTGRES_PASSWORD` and use the same password in `DATABASE_URL`. Keep `127.0.0.1` as the database host for the local Prisma command.
- Set `BETTER_AUTH_SECRET` to a separate random value of at least 32 characters.
- Configure SMTP if you want password reset emails. Google sign-in and S3 storage are optional.

### 3. Start the services

Run these commands from the repository root on a fresh installation. They start PostgreSQL, initialize the database schema, then start the dashboard, API, Redis, and background worker.

```sh
docker compose -f apps/admin/compose.yaml up -d --wait postgres
bun run --cwd packages/db --env-file=../../apps/admin/.env db:push
docker compose -f apps/admin/compose.yaml up -d --build --wait
```

Open [the dashboard](http://localhost:38466) and register the first account. It becomes the administrator. Go to **Indexed Music → Upload songs**, choose a few audio files, and select **Mirelune Storage**.

<details>
<summary>Index existing drives with Kiri</summary>

The [Windows](mirelune-server-start.bat) and [Bash](mirelune-server-start.sh) launchers are an alternative to step 3. They require [Kiri](https://docs.runkiri.com/) and the Docker CLI.

**Review drive access first.** The launchers switch Docker to the Kiri context and mount detected drives with read/write access for the API and worker. Depending on the host, this can include the system drive or home directory.

From the repository root, run `.\mirelune-server-start.bat` on Windows or `bash ./mirelune-server-start.sh` with Bash 4+. Register the first account at [the dashboard](http://localhost:38466), then select **Scanner & Drives → Scan Drives for Music**. See the [admin guide](apps/admin/docs.md) for folder controls and storage options.

</details>

## Connect your phone

Check [Releases](https://github.com/ajmalshahabudeen/mirelune/releases) for an Android APK or [build the app from source](CONTRIBUTING.md#mobile) for Android or iOS.

1. Open Mirelune on the same Wi-Fi network as the server. Allow audio access to include songs stored on the device.
2. In **Settings**, tap **Scan Local Network**. For manual setup, enter the computer's address under **Private LAN Server URL**, for example `http://192.168.1.50:38468`. Use the API port `38468` for playback and `38466` for the dashboard.
3. Play a server track. To keep a copy on the phone, open its three-dot menu and choose **Offline save**.

Offline saving requires a native build with the Mirelune storage module. Expo Go and the web preview omit that option. See the [mobile guide](apps/mirelune/docs.md) for download locations, playlists, and filters.

## Development

This [Bun](https://bun.sh/) workspace uses [Turborepo](https://turbo.build/) to run tasks across apps and packages. After installing dependencies, run `bun --filter mirelune start` to start Expo. The [contribution guide](CONTRIBUTING.md) covers development servers, native builds, and tests.

| Workspace                                                                                    | Purpose                                                   |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [Mobile](apps/mirelune)                                                                      | Expo and React Native player for Android and iOS          |
| [Admin](apps/admin)                                                                          | Next.js dashboard for music, storage, and user management |
| [Backend](apps/admin/backend/docs.md)                                                        | FastAPI streaming API and Dramatiq background jobs        |
| [Web](apps/web) and [desktop](apps/mirelune-desktop)                                         | Next.js starter projects                                  |
| [Auth](packages/auth), [database](packages/db), [mail](packages/mail), and [UI](packages/ui) | Shared services and components                            |
| [ESLint](packages/eslint-config) and [TypeScript](packages/typescript-config)                | Shared development settings                               |

## Community

[Get help](SUPPORT.md), [report a bug or suggest a feature](https://github.com/ajmalshahabudeen/mirelune/issues/new/choose), or [contribute a change](CONTRIBUTING.md). Please follow the [code of conduct](CODE_OF_CONDUCT.md) and [report security issues privately](SECURITY.md).

## License

Mirelune is available under the [MIT License](LICENSE). The mobile app retains [Expo's original MIT notice](apps/mirelune/LICENSE).
