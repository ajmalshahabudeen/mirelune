import { beforeEach, expect, mock, test } from 'bun:test';

const storage = new Map();
const cacheFiles = new Map();
let nextReleaseStatus = 200;
let nextReleaseBody = null;

mock.module('expo', () => ({
  isRunningInExpoGo: () => false,
  requireOptionalNativeModule: () => null,
}));
mock.module('expo-constants', () => ({
  default: {
    expoConfig: {
      version: '1.0.0',
      android: { package: 'com.mirelune.mobile' },
    },
  },
}));
mock.module('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class {},
  File: class {
    constructor(base, name) {
      this.uri = `${base}/${name}`;
      this.contentUri = `content://com.mirelune.mobile.FileSystemFileProvider/cached_expo_files/${name}`;
    }
    get exists() {
      return cacheFiles.has(this.uri);
    }
    get size() {
      return cacheFiles.get(this.uri) ?? 0;
    }
    delete() {
      cacheFiles.delete(this.uri);
    }
    static createDownloadTask() {
      throw new Error('Use test runtime adapter');
    }
  },
}));
mock.module('expo-intent-launcher', () => ({
  ActivityAction: { MANAGE_UNKNOWN_APP_SOURCES: 'android.settings.MANAGE_UNKNOWN_APP_SOURCES' },
  ResultCode: { Success: -1, Canceled: 0 },
  startActivityAsync: async () => ({ resultCode: -1 }),
}));
mock.module('expo-battery', () => ({ BatteryState: { UNKNOWN: 0 } }));
mock.module('expo-network', () => ({}));
mock.module('@react-native-community/netinfo', () => ({ default: {} }));
mock.module('react-native', () => ({
  PermissionsAndroid: {},
  Linking: { openURL: async () => {}, openSettings: async () => {} },
  Platform: { OS: 'android', Version: 35 },
}));
mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key) => storage.get(key) ?? null,
    setItem: async (key, value) => {
      storage.set(key, value);
    },
  },
}));

const {
  compareSemver,
  downloadAndInstallUpdate,
  fetchLatestGitHubReleaseUpdate,
  normalizeVersion,
  parseGitHubRelease,
  selectApkAsset,
} = await import('../src/services/app-updates');
const { useSettingsStore } = await import('../src/store/useSettingsStore');
const { useUpdateStore } = await import('../src/store/useUpdateStore');

beforeEach(() => {
  storage.clear();
  cacheFiles.clear();
  nextReleaseStatus = 200;
  nextReleaseBody = null;
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useUpdateStore.setState(useUpdateStore.getInitialState(), true);
});

test('semver normalization and ordering handle tags, multi-digit minors, and prereleases', () => {
  expect(normalizeVersion(' v1.2.3+45 ')).toBe('1.2.3');
  expect(compareSemver('v1.0.1', '1.0.0')).toBe(1);
  expect(compareSemver('v1.10.0', 'v1.2.0')).toBe(1);
  expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
  expect(compareSemver('v1.0.1-beta.2', 'v1.0.1-beta.1')).toBe(1);
  expect(compareSemver('v1.0.1', 'v1.0.1-beta.2')).toBe(1);
});

test('parseGitHubRelease selects the Mirelune APK and ignores drafts or non-newer tags', () => {
  const assets = [
    { name: 'checksums.txt', browser_download_url: 'https://github.com/a/b/checksums.txt', size: 128 },
    { name: 'other.apk', browser_download_url: 'https://github.com/a/b/other.apk', size: 1000 },
    { name: 'mirelune-v1.0.2.apk', browser_download_url: 'https://github.com/a/b/mirelune-v1.0.2.apk', size: 42000 },
  ];
  expect(selectApkAsset(assets)?.name).toBe('mirelune-v1.0.2.apk');
  expect(parseGitHubRelease({ tag_name: 'v1.0.2', draft: true, assets }, '1.0.0')).toBeNull();
  expect(parseGitHubRelease({ tag_name: 'v1.0.0', assets }, '1.0.0')).toBeNull();
  expect(parseGitHubRelease({ tag_name: 'v1.0.2', assets: [assets[0]] }, '1.0.0')).toBeNull();

  const parsed = parseGitHubRelease(
    {
      tag_name: 'v1.0.2',
      name: 'Mirelune v1.0.2',
      body: 'Bug fixes and speedups',
      html_url: 'https://github.com/ajmalshahabudeen/mirelune/releases/tag/v1.0.2',
      assets,
    },
    '1.0.0',
  );
  expect(parsed).toMatchObject({
    tagName: 'v1.0.2',
    version: '1.0.2',
    title: 'Mirelune v1.0.2',
    notes: 'Bug fixes and speedups',
    apkName: 'mirelune-v1.0.2.apk',
    apkSize: 42000,
  });
});

test('fetchLatestGitHubReleaseUpdate treats 404 (no releases yet) as up to date and parses 200 releases', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      if (nextReleaseStatus === 404) {
        return Response.json({ message: 'Not Found' }, { status: 404 });
      }
      return Response.json(nextReleaseBody, { status: nextReleaseStatus });
    },
  });

  try {
    nextReleaseStatus = 404;
    expect(await fetchLatestGitHubReleaseUpdate('1.0.0', server.url.href)).toEqual({
      currentVersion: '1.0.0',
      update: null,
    });

    nextReleaseStatus = 200;
    nextReleaseBody = {
      tag_name: 'v1.1.0',
      name: 'Mirelune v1.1.0',
      body: 'Auto updater release',
      assets: [
        {
          name: 'mirelune-v1.1.0.apk',
          browser_download_url: 'https://github.com/ajmalshahabudeen/mirelune/releases/download/v1.1.0/mirelune-v1.1.0.apk',
          size: 2048,
        },
      ],
    };

    const result = await fetchLatestGitHubReleaseUpdate('1.0.0', server.url.href);
    expect(result.update?.tagName).toBe('v1.1.0');
    expect(result.update?.apkSize).toBe(2048);
  } finally {
    server.stop(true);
  }
});

test('downloadAndInstallUpdate tracks progress, verifies APK size, and launches Android package installer', async () => {
  const stages = [];
  const progressEvents = [];
  const launchedIntents = [];
  let released = false;

  const update = {
    tagName: 'v1.0.3',
    version: '1.0.3',
    title: 'Mirelune v1.0.3',
    notes: 'Release notes',
    publishedAt: null,
    htmlUrl: 'https://github.com/ajmalshahabudeen/mirelune/releases/tag/v1.0.3',
    apkUrl: 'https://github.com/ajmalshahabudeen/mirelune/releases/download/v1.0.3/mirelune-v1.0.3.apk',
    apkName: 'mirelune-v1.0.3.apk',
    apkSize: 5000,
    prerelease: false,
  };

  const outcome = await downloadAndInstallUpdate(
    update,
    (progress) => progressEvents.push(progress),
    (stage) => stages.push(stage),
    {
      canInstall: () => true,
      createDownloadTask: (_url, dest, options) => ({
        async downloadAsync() {
          options?.onProgress?.({ bytesWritten: 2500, totalBytes: 5000 });
          options?.onProgress?.({ bytesWritten: 5000, totalBytes: 5000 });
          cacheFiles.set(dest.uri, 5000);
          return dest;
        },
        cancel() {},
        release() {
          released = true;
        },
      }),
      startActivityAsync: async (action, params) => {
        launchedIntents.push({ action, params });
        return { resultCode: -1 };
      },
    },
  );

  expect(outcome).toBe('launched');
  expect(released).toBe(true);
  expect(stages).toEqual(['downloading', 'installing']);
  expect(progressEvents.map((p) => p.ratio)).toEqual([0.5, 1]);
  expect(launchedIntents).toEqual([
    {
      action: 'android.intent.action.VIEW',
      params: {
        data: 'content://com.mirelune.mobile.FileSystemFileProvider/cached_expo_files/mirelune-update.apk',
        type: 'application/vnd.android.package-archive',
        flags: 1,
      },
    },
  ]);

  await expect(
    downloadAndInstallUpdate(update, undefined, undefined, {
      canInstall: () => true,
      createDownloadTask: (_url, dest) => ({
        async downloadAsync() {
          cacheFiles.set(dest.uri, 123);
          return dest;
        },
        cancel() {},
        release() {},
      }),
    }),
  ).rejects.toThrow('incomplete');
  expect(cacheFiles.has('file:///cache/mirelune-update.apk')).toBe(false);
});

test('useUpdateStore respects skipped update tags on silent checks and re-prompts on manual check', () => {
  const sampleUpdate = {
    tagName: 'v1.2.0',
    version: '1.2.0',
    title: 'Mirelune v1.2.0',
    notes: '',
    publishedAt: null,
    htmlUrl: 'https://github.com/ajmalshahabudeen/mirelune/releases/tag/v1.2.0',
    apkUrl: 'https://github.com/ajmalshahabudeen/mirelune/releases/download/v1.2.0/mirelune-v1.2.0.apk',
    apkName: 'mirelune-v1.2.0.apk',
    apkSize: 1000,
    prerelease: false,
  };

  useUpdateStore.setState({
    status: 'available',
    availableUpdate: sampleUpdate,
    modalVisible: true,
  });
  useUpdateStore.getState().closeModal(true);

  expect(useUpdateStore.getState().modalVisible).toBe(false);
  expect(useSettingsStore.getState().dismissedUpdateTag).toBe('v1.2.0');

  useUpdateStore.getState().openModal();
  expect(useUpdateStore.getState().modalVisible).toBe(true);
});
