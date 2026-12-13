# `apps/mirelune` Documentation

This folder contains the **Mirelune** Expo SDK 58 mobile application (`React Native 0.88.2`, `Expo Router`, `Zustand`, `Axios`, `Moti`, `Reanimated 4`, `expo-audio`, `expo-media-library`) built with zero authentication to seamlessly combine offline device songs and self-hosted Mirelune server streaming (`apps/admin/backend` on port `38468`).

## Key Capabilities

- **Zero-Auth Dual-Network Discovery**: Automatically probes saved LAN hosts, dev host / emulator loopbacks, and the `/24` Wi-Fi subnet on port `38468` (configurable) at startup and on network transitions, with automatic fallback to a saved **Public Server URL** in Settings.
- **Background Local Audio Scan**: Uses `expo-media-library` (`Query`, `Asset`, `MediaType.AUDIO`, granular `['audio']` permission) to index local device songs in background chunks and shows a top permission prompt banner when audio access is not yet granted.
- **Unified Catalog & Spotify + YouTube Music UI**: Merges online server streams and offline device songs into one unified library (`Home`, `Search`, `Library`, `Settings`, `Now Playing` modal, `MiniPlayer`, `QueueSheet`, `TrackOptionsSheet`).
- **Background Audio, Lock Screen & Media Notifications**: Powered by `expo-audio` `AudioPlaylist` (`enableBackgroundPlayback: true`, Android Media3 `MediaSessionService`, iOS `MPRemoteCommandCenter`) with play/pause, next/previous track controls, metadata updates, and gapless queue handling.
- **Battery Optimization & Background Tasks**: Uses `expo-battery` and `expo-background-task` / `expo-task-manager` to defer periodic background scans on Low Power Mode or low battery, plus an Android battery optimization settings shortcut via `expo-intent-launcher`.

## Files & Folders

- `package.json`: Declares Expo SDK 58 dependencies (`expo-audio`, `expo-asset`, `expo-document-picker`, `expo-media-library`, `expo-network`, `@react-native-community/netinfo`, `expo-notifications`, `expo-background-task`, `expo-task-manager`, `expo-battery`, `expo-intent-launcher`, `expo-linear-gradient`, `expo-blur`, `expo-haptics`, `@shopify/flash-list`, `@react-native-async-storage/async-storage`, `@react-native-community/slider`, `zustand`, `axios`, `moti`, `eslint-config-expo`) and `lint`, `typecheck`, and `build` (`expo export --output-dir dist`) scripts.
- `app.json`: Configures Mirelune app metadata, dark theme, Mirelune icons/splash, Android permissions (including `INTERNET`, `READ_MEDIA_AUDIO`, `POST_NOTIFICATIONS`, foreground playback), SPA `"web": { "output": "single" }`, `expo-audio` background playback plugin (`recordAudioAndroid: false`), `expo-media-library` granular `audio` permissions, `expo-notifications`, `expo-background-task`, `expo-asset`, and `./plugins/withCleartextNetworking`.
- `plugins/withCleartextNetworking.js`: Custom Expo config plugin created to allow plain HTTP LAN discovery/streaming (`android:usesCleartextTraffic="true"`, iOS `NSAllowsLocalNetworking` / `NSAllowsArbitraryLoads`) and declare `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, and `WAKE_LOCK`.
- `eslint.config.mjs`: Flat ESLint configuration created using `eslint-config-expo/flat.js` with ignores for `dist/`, `.expo/`, `node_modules/`, `scripts/`, and `plugins/`.
- `tsconfig.json`: TypeScript strict configuration mapping `@/*` to `./src/*` and `@/assets/*` to `./assets/*`.
- `assets/images/`: Contains `mirelune-logo.png`, `icon.png`, `splash-icon.png`, `favicon.png`, and adaptive icon assets copied from the root `logo.png`.
- `src/`: Application source code (see `src/docs.md`).
