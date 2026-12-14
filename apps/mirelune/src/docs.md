# `apps/mirelune/src` Documentation

This directory houses the TypeScript application source for the **Mirelune** Expo mobile app.

## Files & Purposes

### `app/` (Expo Router Screens)
- `app/_layout.tsx`: Root layout with root `ErrorBoundary` fallback, initializing `GestureHandlerRootView`, `SafeAreaProvider`, dark `StatusBar` / `NavigationBar`, `audioEngine`, notification channels, battery listeners, `MediaLibrary` change listener, initial background local scan, deferred automatic LAN/Public server discovery, `NetInfo` network transition listener, and `AppState`-aware `mobileRealtimeSync` WebSocket sync.
- `app/(tabs)/_layout.tsx`: Custom floating translucent tab bar (`Home`, `Search`, `Library`, `Settings`) hosting the docked `<MiniPlayer />` above bottom navigation.
- `app/(tabs)/index.tsx`: **Home** screen featuring the top `<PermissionBanner />`, filter chips (`All Music`, `On Device`, `Server`, `Liked`), 2-column Quick Picks grid, Recently Played horizontal shelf, and unified `FlashList` song catalog.
- `app/(tabs)/search.tsx`: **Search** screen performing instant local filtering plus debounced Axios `GET /api/tracks` queries, recent search history, format category tiles, and server drive filters.
- `app/upload.tsx` and `services/song-uploads.ts` manage the multi-select upload flow and destination picker. `services/combined-tracks.ts` prefers matching device copies in mixed lists.
- `app/(tabs)/library.tsx`: **Library** screen with `Songs` (`FlashList` with source filters, sorting, and an upload shortcut), `Playlists` (mixed server + device playlists), `Albums`, `Artists`, and `Drives` (mirroring `apps/admin` physical drives + S3 secondary storage, drive and S3 upload, and remote Dramatiq `POST /api/scans` dispatch).
- `app/(tabs)/settings.tsx`: **Settings** screen for server port (`38468`), LAN radar scan, Private LAN URL, saved Public Server URL, live WebSocket & S3 Cloud status pills, connection priority (`Auto`, `LAN Only`, `Public Only`), local audio permissions, background task status, notifications, cellular streaming, buffer size, and Android battery optimization settings.
- `app/player.tsx`: Full-screen **Now Playing** modal with artwork gradient backdrop, clean source label (`PLAYING FROM DEVICE STORAGE` / `PLAYING FROM S3 CLOUD` / `PLAYING FROM SERVER`), Moti spring artwork animation, scrubbing slider, shuffle/repeat/playback-rate controls, favorite toggle, direct Add to Playlist button, and Up Next queue drawer.

### `components/`
- `components/Motion.tsx`: Typed wrapper around `moti`'s `MotiView` (`MotionView`) reconciling `MotiTransition` strict TypeScript definitions with Reanimated 4.
- `components/MireluneHeader.tsx`: Clean branded header with Mirelune logo, optional subtitle, and search/settings icon buttons (without network indicators).
- `components/PermissionBanner.tsx`: Top banner displayed when device audio storage permission is missing (or showing live background scan progress).
- `components/ArtworkTile.tsx`: Deterministic `LinearGradient` / image artwork tile with Moti animated equalizer bars for the active track.
- `components/TrackRow.tsx`: Reusable virtualized song row displaying artwork, title, artist/album, source badge (`Device` vs `Server · Drive`), format, duration, favorite toggle, and menu trigger.
- `components/TrackOptionsSheet.tsx`: Bottom modal sheet for Play Now, Play Next, Add to Queue, Favorite, Add to Playlist, and track technical info.
- `components/MiniPlayer.tsx`: Persistent floating glass mini-player above the tab bar with live progress bar, Add to Playlist, Play/Pause, and Next controls.
- `components/QueueSheet.tsx`: Interactive Up Next queue drawer supporting jump-to-track, item reordering, long-press song options, removal, and clearing.

### `services/`
- `services/api.ts`: Axios client factory (`createApiClient`) and typed wrappers for Mirelune FastAPI (`/health`, `/api/drives`, `/api/tracks`, `/api/tracks/upload`, `/api/scans`, `/api/tracks/{id}/stream`).
- `services/realtime.ts`: `MobileRealtimeSync` (`mobileRealtimeSync`) built directly on React Native's native `WebSocket` (avoiding `partysocket` `MessageEvent` crashes in Hermes) with exponential backoff reconnect to FastAPI `WS /ws?client=mobile` to live-sync scan progress, purge events, S3 uploads, and track updates.
- `services/discovery.ts`: Safe automatic network discovery (`discoverServerConnection`) combining `expo-network`, `@react-native-community/netinfo`, `expo-constants` Metro host IP, emulator loopbacks, throttled batched `/24` LAN port scanning, React Native-safe URL port normalization, and Public URL fallback.
- `services/device-library.ts` derives directory names and song counts, filters local tracks and playlist membership, and converts device duration values.
- `services/playback-window.ts` maps native player indices to the full queue and keeps upcoming tracks available during long playback sessions.
- `services/localScanner.ts`: Background device audio indexer (`scanDeviceAudioInBackground`) using `expo-media-library` (`Query`, `Asset`, `MediaType.AUDIO`, granular `['audio']` permission) with filename metadata parsing and frame-friendly chunk yields.
- `services/audioEngine.ts`: Singleton `expo-audio` `AudioPlaylist` playback engine (`audioEngine`) handling synchronous stop/mute/clear/release before track changes (preventing overlap), delayed lock-screen metadata sync, Expo Go Android safe fallback, background playback, lock-screen controls, preloading, queue mutations, shuffle, repeat, and playback rate.
- `services/shuffle.ts` applies Fisher–Yates to unique playable songs. Selecting a song explicitly keeps it first. During playback, the engine tracks played IDs and shuffles only the unheard songs. With Repeat All, the native player wraps to the first song and the engine reshuffles the remaining songs.
- `services/backgroundTasks.ts`: Battery-aware `expo-task-manager` / `expo-background-task` periodic sync definition, `expo-battery` monitoring, `expo-notifications` channel/permission setup, and Android battery optimization intent launcher.

### `store/` (Zustand Global State)
- `store/useSettingsStore.ts`: AsyncStorage-persisted settings (`serverPort`, `privateServerUrl`, `publicServerUrl`, `connectionPreference`, `autoScanLanOnOpen`, `backgroundSyncEnabled`, `streamOnCellular`, `forwardBufferSeconds`, `hapticsEnabled`).
- `store/useConnectionStore.ts`: Live connection state, `wsStatus`, LAN scan progress, FastAPI health, mounted drives, S3 drive entry, recent server scan jobs, and discovery/realtime update actions.
- `store/changed-storage.ts` skips unchanged writes and persists frequent history and folder changes separately from the device scan.
- `store/useLibraryStore.ts`: Persisted on-device local tracks, per-device liked songs (`favoriteIds` + `favoriteTracks` in mobile `AsyncStorage`, isolated per device and never stored in backend DB), recent tracks, search history, plus server track sync, `mergeUnifiedTracks`, and `resolveLikedTracks`.
- `store/playlist-store.ts` saves playlist names, ordered track IDs, and shared track metadata using `expo-sqlite/kv-store` on mobile and AsyncStorage on web. It imports existing playlists after library hydration. A saved empty list takes precedence over the old snapshot so deleted playlists stay deleted.
- `store/usePlayerStore.ts`: Active queue, current track, playback timestamps, buffering/playing state, shuffle, repeat mode, and playback rate.
- `store/useSystemStore.ts`: Battery level, charging state, Low Power Mode, Android battery optimization status, notification permission, and background task registration state.

### `constants/` & `types/`
- `constants/theme.ts`: YouTube Music + Spotify obsidian palette tokens, spacing constants, artwork gradient generator, and duration/byte formatters.
- `types/music.ts`: Shared TypeScript models for unified tracks, server API DTOs, drives, scan jobs, playlists, and connection/permission states.
- `types/declarations.d.ts`: Expo and CSS module ambient type declarations.
