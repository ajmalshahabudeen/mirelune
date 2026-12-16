# `apps/mirelune/src` Documentation

This directory houses the TypeScript application source for the **Mirelune** Expo mobile app.

## Files & Purposes

### `app/` (Expo Router Screens)
- `app/_layout.tsx`: Root layout with root `ErrorBoundary` fallback, initializing `GestureHandlerRootView`, `SafeAreaProvider`, dark `StatusBar` / `NavigationBar`, `audioEngine`, notification channels, battery listeners, `MediaLibrary` change listener, initial background local scan, deferred automatic LAN/Public server discovery, deferred Better Auth session refresh (`useAuthStore`), deferred GitHub Releases auto-update check (`UpdateModal`), `NetInfo` network transition listener, `AppState`-aware `mobileRealtimeSync` WebSocket sync, and registering `auth/index`, `auth/login`, and `auth/register` routes.
- `app/(tabs)/_layout.tsx`: Custom floating translucent tab bar (`Home`, `Search`, `Library`, `Settings`) hosting the docked `<MiniPlayer />` above bottom navigation.
- `app/(tabs)/index.tsx`: **Home** screen featuring the top `<PermissionBanner />`, `<UpdateBanner />`, filter chips (`All Music`, `On Device`, `Server`, `Liked`), 2-column Quick Picks grid, Recently Played horizontal shelf, and unified `FlashList` song catalog.
- `app/(tabs)/search.tsx`: **Search** screen performing instant local filtering plus debounced Axios `GET /api/tracks` queries, recent search history, format category tiles, and server drive filters.
- `app/upload.tsx` and `services/song-uploads.ts` manage the multi-select upload flow and destination picker. `services/combined-tracks.ts` prefers matching device copies in mixed lists.
- `app/(tabs)/library.tsx`: **Library** screen with `Songs` (`FlashList` with source filters, sorting, and an upload shortcut), `Playlists` (mixed server + device playlists), `Albums`, `Artists`, and `Drives` (mirroring `apps/admin` physical drives + S3 secondary storage, drive and S3 upload, and remote Dramatiq `POST /api/scans` dispatch).
- `app/(tabs)/settings.tsx` mounts the optional `<AccountTopCard />` at the top of Settings and manages server connections (including optional Admin Auth URL override), device permissions, song filters, offline storage, notifications, stream timeout, Android battery optimization, and GitHub Releases app updates.
- `app/auth/index.tsx`: Dedicated optional account landing screen opened from Settings with animated Blobatar preview and **Login** / **Create Account** buttons plus Google OAuth shortcut.
- `app/auth/login.tsx`: Dedicated Better Auth Login screen using React Hook Form + Zod + Reanimated animations and Admin dark colors for username/email + password (plus 2FA step when enabled) and Google OAuth.
- `app/auth/register.tsx`: Dedicated Better Auth Registration screen using React Hook Form + Zod + Reanimated animations and Admin dark colors for full name, username (with live Blobatar preview), email, password, confirm password, and Google OAuth (creates standard non-admin user).
- `app/player.tsx`: Full-screen **Now Playing** modal with artwork gradient backdrop, clean source label (`PLAYING FROM DEVICE STORAGE` / `PLAYING FROM S3 CLOUD` / `PLAYING FROM SERVER`), Reanimated spring artwork animation, scrubbing slider, shuffle/repeat/playback-rate controls, favorite toggle, direct Add to Playlist button, and Up Next queue drawer.

### `components/`
- `components/AccountTopCard.tsx`: Optional Settings top card displaying a random animated Blobatar + Login button when signed out, or the authenticated username, email, role badge, username-matched Blobatar, and Logout button when signed in.
- `components/AuthFormControls.tsx`: React Hook Form + Reanimated form controls (`AuthAlert`, `AuthFormField` with focus border animation and password reveal toggle, spring-animated `AuthButton`, `GoogleAuthButton`, `AuthSeparator`) styled with `AdminAuthColors`.
- `components/AuthShell.tsx`: Animated dark card container matching `apps/admin/components/auth/auth-shell.tsx` with Mirelune branding, back navigation, and inline Admin Auth server discovery/URL override bar.
- `components/UserBlobatar.tsx`: Cross-platform wrapper around `@blobatar/react-native` (`Blobatar` and `MorphingBlobatar`) with Reanimated 4 UI-thread idle breathing/floating motion compiled against the workspace `react-native-worklets` version and honoring `useReducedMotion()`.
- `components/Motion.tsx` defines shared Reanimated entrance animations and the reduced-motion-aware transitions for tab and playback highlights.
- `components/MireluneHeader.tsx`: Clean branded header displaying the transparent `Lune.` Mirelune logo (`assets/images/mirelune-logo.png`) on a transparent wrap without a white backdrop, optional subtitle, and search/settings icon buttons.
- `components/PermissionBanner.tsx`: Top banner displayed when device audio storage permission is missing (or showing live background scan progress).
- `components/UpdateBanner.tsx`: Dismissible Home banner created for GitHub Releases updates when a newer version tag is available.
- `components/UpdateModal.tsx`: Modal prompt created to show release notes, live APK download progress, Android unknown-apps permission shortcut, and install/GitHub actions.
- `components/ArtworkTile.tsx`: Deterministic `LinearGradient` / image artwork tile with Reanimated equalizer bars for the active track.
- `components/TrackRow.tsx`: Reusable virtualized song row displaying artwork, title, artist/album, source badge (`Device` vs `Server · Drive`), format, duration, favorite toggle, and menu trigger.
- `components/TrackOptionsSheet.tsx` provides per-song playback, queue, like, playlist, offline save, selection and deletion actions.
- `components/SongSelection.tsx` provides multi-select controls and deletion confirmation. `services/song-actions.ts` processes saved downloads, media library assets and confirmed server deletions separately.
- `components/MiniPlayer.tsx`: Persistent floating glass mini-player above the tab bar with live progress bar, Add to Playlist, Play/Pause, and Next controls.
- `components/QueueSheet.tsx`: Interactive Up Next queue drawer supporting jump-to-track, item reordering, long-press song options, removal, and clearing.

### `services/`
- `services/admin-urls.ts`: Pure Admin Better Auth URL normalization (`DEFAULT_ADMIN_PORT = 38466`), candidate derivation from FastAPI LAN/public endpoints, and `/api/health` probing with zero Expo native dependencies.
- `services/admin-auth.ts`: Dynamic Better Auth client factory (`createAuthClient` + `expoClient` with `expo-secure-store` on native / `localStorage` on web, `usernameClient`, `twoFactorClient`, `x-mirelune-client: mobile` header) and `resolveAdminServer`.
- `services/auth-validation.ts`: Zod v4 schemas (`loginSchema`, `registerSchema`, `twoFactorSchema`) for React Hook Form validation on mobile auth screens.
- `services/api.ts`: Axios client factory (`createApiClient`) and typed wrappers for Mirelune FastAPI (`/health`, `/api/drives`, `/api/tracks`, `/api/tracks/upload`, `/api/scans`, `/api/tracks/{id}/stream`).
- `services/app-updates.ts`: GitHub Releases APK updater created to query `ajmalshahabudeen/mirelune` latest release tags, compare semver tags, download the `.apk` via Expo SDK 58 `File.createDownloadTask` into `Paths.cache`, verify download size, and launch Android's package installer via `expo-intent-launcher` (`contentUri`) or open `MANAGE_UNKNOWN_APP_SOURCES`.
- `services/realtime.ts`: `MobileRealtimeSync` (`mobileRealtimeSync`) built directly on React Native's native `WebSocket` (avoiding `partysocket` `MessageEvent` crashes in Hermes) with exponential backoff reconnect to FastAPI `WS /ws?client=mobile` to live-sync scan progress, purge events, S3 uploads, and track updates.
- `services/discovery.ts`: Safe automatic network discovery (`discoverServerConnection`) combining `expo-network`, `@react-native-community/netinfo`, `expo-constants` Metro host IP, emulator loopbacks, throttled batched `/24` LAN port scanning, React Native-safe URL port normalization, and Public URL fallback.
- `services/device-library.ts` derives directory names and song counts, filters local tracks and playlist membership, and converts device duration values.
- `services/playback-window.ts` maps native player indices to the full queue and keeps upcoming tracks available during long playback sessions.
- `services/localScanner.ts`: Background device audio indexer (`scanDeviceAudioInBackground`) using `expo-media-library` (`Query`, `Asset`, `MediaType.AUDIO`, granular `['audio']` permission) with filename metadata parsing and frame-friendly chunk yields.
- `services/audioEngine.ts` manages the native playlist, background playback, lock-screen metadata, queue edits, shuffle, repeat and playback rate. It reuses the active `AudioPlaylist` in place across skips, jumps, and shuffle pass resets (coalescing lock-screen updates, extending the window ahead of `next()`, and filtering stale native events), creating a fresh player only on first play, after `clearQueue()`, or when recovering from a stream error or timeout.
- `services/shuffle.ts` applies Fisher–Yates to unique playable songs. Selecting a song explicitly keeps it first. During playback, the engine tracks played IDs and shuffles only the unheard songs. With Repeat All, the native player wraps to the first song and the engine reshuffles the remaining songs.
- `services/backgroundTasks.ts`: Battery-aware `expo-task-manager` / `expo-background-task` periodic sync definition, `expo-battery` monitoring, `expo-notifications` channel/permission setup, and Android battery optimization intent launcher.

### `store/` (Zustand Global State)
- `store/useAuthStore.ts`: Zustand store (persisted via `AsyncStorage` for offline profile display + synced with Better Auth `getSession()` via `SecureStore` cookies) managing `user`, `session`, `adminUrl`, `googleOAuthEnabled`, random session `guestSeed`, sign-in, 2FA, normal-user registration, Google OAuth, and sign-out.
- `store/useSettingsStore.ts` persists server preferences (including `adminPort` and `adminServerUrl`), the offline folder, `streamTimeoutSeconds`, background sync, haptics, `autoCheckUpdates`, and `dismissedUpdateTag` in AsyncStorage.
- `store/useUpdateStore.ts`: Zustand store created to manage GitHub Releases update checking, deduplicated download/install state, progress tracking, and modal visibility.
- `store/useConnectionStore.ts`: Live connection state, `wsStatus`, LAN scan progress, FastAPI health, mounted drives, S3 drive entry, recent server scan jobs, and discovery/realtime update actions.
- `store/changed-storage.ts` skips unchanged writes and persists frequent history and folder changes separately from the device scan.
- `store/useLibraryStore.ts`: Persisted on-device local tracks, per-device liked songs (`favoriteIds` + `favoriteTracks` in mobile `AsyncStorage`, isolated per device and never stored in backend DB), recent tracks, search history, plus server track sync, `mergeUnifiedTracks`, and `resolveLikedTracks`.
- `store/playlist-store.ts` saves playlist names, ordered track IDs, and shared track metadata using `expo-sqlite/kv-store` on mobile and AsyncStorage on web. It imports existing playlists after library hydration. A saved empty list takes precedence over the old snapshot so deleted playlists stay deleted.
- `store/usePlayerStore.ts`: Active queue, current track, playback timestamps, buffering/playing state, shuffle, repeat mode, and playback rate.
- `store/useSystemStore.ts`: Battery level, charging state, Low Power Mode, Android battery optimization status, notification permission, and background task registration state.

### `constants/` & `types/`
- `constants/theme.ts`: YouTube Music + Spotify obsidian palette tokens, `AdminAuthColors` exact dark-mode OKLCH equivalents from `apps/admin`, spacing constants, artwork gradient generator, and duration/byte formatters.
- `types/music.ts`: Shared TypeScript models for unified tracks, server API DTOs, drives, scan jobs, playlists, and connection/permission states.
- `types/declarations.d.ts`: Expo and CSS module ambient type declarations.
