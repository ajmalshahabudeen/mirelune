# `apps/mirelune` Documentation

This folder contains the **Mirelune** Expo SDK 58 mobile application (`React Native 0.88.2`, `Expo Router`, `Zustand`, `Axios`, `Reanimated 4`, `expo-audio`, `expo-media-library`) built with zero authentication to seamlessly combine offline device songs and self-hosted Mirelune server streaming (`apps/admin/backend` on port `38468`).

## Key Capabilities

- **Zero-Auth Dual-Network Discovery**: Automatically probes saved LAN hosts, dev host / emulator loopbacks, and the `/24` Wi-Fi subnet on port `38468` (configurable) at startup and on network transitions, with automatic fallback to a saved **Public Server URL** in Settings.
- **Background Local Audio Scan**: Uses `expo-media-library` (`Query`, `Asset`, `MediaType.AUDIO`, granular `['audio']` permission) to index local device songs in background chunks and shows a top permission prompt banner when audio access is not yet granted.
- **Unified Catalog & Spotify + YouTube Music UI**: Merges online server streams and offline device songs into one unified library (`Home` with a horizontally scrollable 12-card Quick Picks shelf including Liked Songs, Recently Played, playlists, and tracks, `Search`, `Library`, `Settings` with a dedicated Haptic Feedback toggle defaulting to OFF, `Now Playing` modal, `MiniPlayer`, and transparent black-blurred `GlassSheet` drawers for `QueueSheet`, `TrackOptionsSheet`, and floating `SelectionBar`).
- **Background Audio, Lock Screen & Media Notifications**: Powered by `expo-audio` `AudioPlaylist` (`enableBackgroundPlayback: true`, Android Media3 `MediaSessionService`, iOS `MPRemoteCommandCenter`) with play/pause, next/previous track controls, metadata updates, and gapless queue handling.
- **Battery Optimization & Background Tasks**: Uses `expo-battery` and `expo-background-task` / `expo-task-manager` to defer periodic background scans on Low Power Mode or low battery, plus an Android battery optimization settings shortcut via `expo-intent-launcher`.

## Public server URL

In Settings, enter the FastAPI address available on your trusted network, for example `https://device.tailnet.ts.net/music`. The app defaults to HTTPS and removes explicit ports from new and saved public URLs. The LAN port applies only to local discovery and private addresses.

The URL must serve the mobile API at `/health`, `/api/*` and `/ws` under the supplied path. A proxy pointing only to the admin dashboard cannot serve mobile requests. Keep the API private because it accepts uploads and streams without a login.

## Upload songs

Open **Settings → Upload songs** or use the Library upload shortcut. Select scanned audio, including songs from hidden device folders, and use **+** to add more files from the system picker. Review the selection, choose a writable server drive or active S3/R2 location, then upload. Successful uploads leave the selection, so you can retry any remaining songs.

Combined lists prefer the device copy when a title or filename stem matches and the two known durations differ by at most half a second. Uploads remain accessible in server-only results until you save them offline.

## Offline saves and song filters

Hold a server song or tap its three dots and select **Offline save**. Mirelune reuses a matching device file or downloads the song, then shows the device copy in the library, likes, playlists and queue. When the server is unreachable, server filters, drives and streams disappear. Saved playlist memberships remain intact.

Android saves to the shared **Downloads** folder. On iOS, look in **Files → On My iPhone or iPad → Mirelune → Downloads**. To change where future songs go, open **Settings → Offline save location → Choose folder**, select a writable folder and confirm **Use folder**. Existing files stay in their original locations. **Use Downloads** restores the default.

Offline saving needs a native build containing the local `mirelune-storage` module. Expo Go and the web preview omit this option.

**Settings → Song filters** has two independent switches, both enabled by default. The first hides WhatsApp audio, Opus files and songs under device folders with an accessible `.nomedia` marker. The second hides songs shorter than 20 seconds. Enter a different minimum in seconds to change the cutoff. Songs with an unknown length remain visible. The device scanner can only list media exposed by the operating system.

## Select and delete songs

Hold a song or open its three-dot menu and tap **Select songs**. Tap rows to change the selection or use **Select all** for the current list. **Like** keeps existing likes. **Playlist** adds songs to a new or existing playlist. **Offline save** saves the selected server songs to the configured folder.

Use **Delete** in the song menu or selection bar to review the files. Device files use the phone’s storage permissions. Deleting an offline copy leaves its server original available. Deleting a server file affects all listeners and needs a single-use code from **Admin → Music Library → Phone deletion code**. Enter each digit from 1 through 6 once in the order shown. The code expires after five minutes or three incorrect attempts and covers up to 1,000 server songs. In a mixed selection, server deletion runs first. Canceling a later device permission prompt leaves any completed server deletions in place.

Install a new native build for deletion of saved downloads. If a local song or stream fails or stalls, tap Play to retry or select another song. Mirelune keeps the queue and starts a fresh player. **Settings → Stream timeout** defaults to 20 seconds. The native playlist handles buffering without downloading extra copies of upcoming songs.

## Device folders and playback

Settings → Device Folders lists each directory discovered by the device scanner. New folders start enabled. Turning a folder off hides its songs in all listening views and removes them from the active queue. Turning it back on restores the songs to the library, liked songs and saved playlists. Files without a usable directory appear under Other device audio.

The scanner converts SDK 58 device durations from milliseconds to seconds. The library upgrades previously cached device durations once. The player starts with at most 20 native sources and loads more as playback advances. Up Next still displays the complete queue. Drag down on the header, artwork, or song details to minimize the player and keep listening. Drag down on the mini-player to stop playback and clear the queue.

Server folders are managed separately in **Admin → Settings → Folders**. The mobile app refreshes visibility when the server sends an update or reconnects. It hides disabled server songs from cached likes, search, playlists and the playback queue while retaining their saved memberships.

## Playlists and shuffle

In Library → Playlists, create a list or expand a saved list to rename it, remove songs, or confirm deletion. Hold a song in a list or tap the plus icon in either player to choose playlists. Each checkmark saves immediately. Playlist membership and song information stay on the device. Streaming still requires the server.

Play All starts in order. Shuffle starts a random pass through the selected songs. Turning shuffle on midway keeps the current song and includes earlier songs you have not heard. Each playable song appears once per pass. Repeat All starts another pass and Repeat One switches shuffle off.

Mobile builds need to include `expo-sqlite`. Rebuild existing native clients before running this version. Run `bun run test` (or `bun test --isolate tests`) in `apps/mirelune` for playlist, sync, auth, and playback regression tests. The tests use storage and audio test doubles.

## Android startup and release checks

Android initializes WorkManager for `expo-background-task` before React Native loads. Room opens its database by calling the no-argument constructor of `androidx.work.impl.WorkDatabase_Impl` through reflection. The `expo-build-properties` rule in `app.json` preserves that constructor in minified releases. If it is stripped, Android exits in `InitializationProvider` before the splash screen code or LAN discovery can run.

After settings load, the root layout initializes audio, notifications and battery monitoring, checks local audio access and registers background sync according to the user's preference. With auto-scan enabled, it schedules discovery after 250 ms. A successful connection starts library sync and the WebSocket.

Test startup using a fresh **release APK**. Cold-start offline, then launch with a reachable server and verify the library loads. Background and reopen the app to check reconnection. If it closes immediately, inspect `adb logcat -b crash -d`. Expo Go and JavaScript exports do not exercise the APK's R8 rules.

## GitHub Releases & In-App Android APK Auto-Updates

- Pushing a version tag matching `v*` (e.g. `v1.0.1`) or dispatching `.github/workflows/release-android.yml` manually triggers GitHub Actions using Bun (`oven-sh/setup-bun`), syncs `app.json` `expo.version` to match the tag's semver, runs `typecheck`/`lint`/tests, builds the Android APK via `bunx eas-cli build --platform android --profile preview` (using `EXPO_TOKEN` repository secret), verifies the `.apk` archive, and publishes it to GitHub Releases (`ajmalshahabudeen/mirelune`).
- Standalone Android builds check `https://api.github.com/repos/ajmalshahabudeen/mirelune/releases/latest` at startup (after 1.2s when `autoCheckUpdates` is enabled) and manually from **Settings → App Updates**. Newer release tags prompt via `<UpdateModal />` and `<UpdateBanner />`, download the `.apk` into `Paths.cache` via SDK 58 `File.createDownloadTask`, verify size, and open Android's package installer via `expo-intent-launcher` (`contentUri` + `REQUEST_INSTALL_PACKAGES`).

## Optional mobile account

Listening, local scans, playlists, and server streaming work without signing in. An optional **Login** card appears only at the top of **Settings**, showing a random animated [Blobatar](https://blobatar.dev/) (`@blobatar/react-native`) while signed out and displaying the authenticated user's username, email, and deterministic username-matched Blobatar after sign-in.

Tapping **Login** opens the account screen. **Sign in** and **Create account** use the same black AMOLED theme as Settings. Tap the server status to edit the server address.
- **Sign In**: username or email + password (including 2FA when enabled on an admin account) and Google OAuth via `@better-auth/expo` (`expo-secure-store` + `expo-web-browser`).
- **Register**: full name, username (with live Blobatar preview), email, password, confirm password, and Google OAuth. Mobile registrations create standard active listener accounts (`role: "user"`, `banned: false`) that are blocked from signing into the Admin Web dashboard, while admins and standard users alike can sign into the mobile app.

The mobile app discovers the Better Auth server (`:38466` on LAN or the server HTTPS origin behind a reverse proxy) automatically from the connected music server or via the optional **Auth Server URL** override in Settings and the Auth header.

## Cross-device likes & playlists sync

Likes and playlists save locally first on the device so playback and library curation always work offline and without an account. Whenever authenticated, every like/unlike and playlist action (create, rename, delete, add/remove tracks) saves on **both** the device and the Mirelune server (`/api/library/sync` backed by PostgreSQL `user_liked_tracks`, `user_playlists`, `user_playlist_tracks`). Unauthenticated edits remain on the device cleanly and automatically sync up to the server (merging with existing server items and deduplicating unlinked same-name playlists) once signed in.

New devices automatically pull synced likes and playlists from the server on login, startup, foreground resume, network reconnect, or real-time WebSocket `library.user_updated` events, and resolve tracks across server IDs (`srv:`), purged/re-indexed server tracks, and cross-device local files (`meta:`) while keeping unrelated users' libraries isolated on account switches. A compact **Sync** icon button in **Settings** next to **Download music online** triggers immediate two-way synchronization and displays pending status when offline.

## Files & Folders

- `package.json`: Declares Expo SDK 58 dependencies (`better-auth`, `@better-auth/expo`, `expo-secure-store`, `blobatar`, `@blobatar/react-native`, `react-native-svg`, `react-hook-form`, `@hookform/resolvers`, `zod`, `expo-audio`, `expo-asset`, `expo-document-picker`, `expo-media-library`, `expo-network`, `@react-native-community/netinfo`, `expo-notifications`, `expo-background-task`, `expo-task-manager`, `expo-battery`, `expo-intent-launcher`, `expo-linear-gradient`, `expo-blur`, `expo-haptics`, `@shopify/flash-list`, `@react-native-async-storage/async-storage`, `@react-native-community/slider`, `zustand`, `axios`, `react-native-reanimated`, `eslint-config-expo`) and `lint`, `typecheck`, `test` (`bun test --isolate tests`), and `build` (`expo export --output-dir dist`) scripts.
- `app.json`: Configures Mirelune app metadata, AMOLED dark theme (`userInterfaceStyle: "dark"`, `backgroundColor: "#000000"`), Mirelune icons/splash (transparent logo assets for Android adaptive/monochrome icons, splash screen, Android notifications, iOS 18 dark icon, and web favicon; opaque normal logo `icon.png` only for top-level/iOS light icons where transparency is unsupported), Android permissions (including `INTERNET`, `READ_MEDIA_AUDIO`, `POST_NOTIFICATIONS`, `REQUEST_INSTALL_PACKAGES` for GitHub APK updates, foreground playback), SPA `"web": { "output": "single" }`, `expo-audio` background playback plugin (`recordAudioAndroid: false`), `expo-media-library` granular `audio` permissions, `expo-notifications`, `expo-background-task`, `expo-asset`, `expo-sqlite`, `expo-secure-store`, and `./plugins/withCleartextNetworking`.
- `eas.json`: EAS Build & Submit configuration (`appVersionSource: "remote"`, `preview` profile configured with `distribution: "internal"`, `autoIncrement: true`, and `android.buildType: "apk"` for GitHub Release distribution).
- `plugins/withCleartextNetworking.js`: Custom Expo config plugin created to allow plain HTTP LAN discovery/streaming (`android:usesCleartextTraffic="true"`, iOS `NSAllowsLocalNetworking` / `NSAllowsArbitraryLoads`) and declare `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, and `WAKE_LOCK`.
- `eslint.config.mjs`: Flat ESLint configuration created using `eslint-config-expo/flat.js` with ignores for `dist/`, `.expo/`, `node_modules/`, `scripts/`, and `plugins/`.
- `tsconfig.json`: TypeScript strict configuration mapping `@/*` to `./src/*` and `@/assets/*` to `./assets/*`.
- `assets/images/`: Contains transparent `Lune.` logo variants generated from `logo-transaparent.png` (`mirelune-logo.png`, `android-icon-foreground.png`, `android-icon-monochrome.png`, `ios-icon-dark.png`, `splash-icon.png`, `notification-icon.png`, `favicon.png`) and the opaque normal `icon.png` copied from `logo.png` for icon slots that do not support alpha transparency.
- `src/`: Application source code (see `src/docs.md`).
