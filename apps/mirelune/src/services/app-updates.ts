import axios, { isAxiosError } from 'axios';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { File, Paths, type DownloadTask } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

export const GITHUB_OWNER = 'ajmalshahabudeen';
export const GITHUB_REPO = 'mirelune';
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

const ANDROID_INSTALL_ACTION = 'android.intent.action.VIEW';
const ANDROID_APK_MIME_TYPE = 'application/vnd.android.package-archive';
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const UPDATE_APK_FILENAME = 'mirelune-update.apk';

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  content_type?: string;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface AvailableAppUpdate {
  tagName: string;
  version: string;
  title: string;
  notes: string;
  publishedAt: string | null;
  htmlUrl: string;
  apkUrl: string;
  apkName: string;
  apkSize: number | null;
  prerelease: boolean;
}

export interface UpdateDownloadProgress {
  bytesWritten: number;
  totalBytes: number;
  ratio: number;
}

export type ApkInstallResult = 'launched' | 'canceled';

interface ParsedSemver {
  core: [number, number, number];
  prerelease: string[];
}

let activeDownloadTask: DownloadTask | null = null;

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split('+')[0] ?? '';
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw);
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1] ?? 0);
  const minor = Number(match[2] ?? 0);
  const patch = Number(match[3] ?? 0);
  if (![major, minor, patch].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split('.').filter(Boolean) : [];
  return { core: [major, minor, patch], prerelease };
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  // A stable version has higher precedence than a prerelease of the same core version.
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;

  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;

    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) return diff > 0 ? 1 : -1;
      continue;
    }
    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    }
    const cmp = left.localeCompare(right);
    if (cmp !== 0) return cmp > 0 ? 1 : -1;
  }
  return 0;
}

export function compareSemver(leftRaw: string, rightRaw: string): number {
  const left = parseSemver(leftRaw);
  const right = parseSemver(rightRaw);
  if (!left || !right) {
    const a = normalizeVersion(leftRaw);
    const b = normalizeVersion(rightRaw);
    if (a === b) return 0;
    return a.localeCompare(b) > 0 ? 1 : -1;
  }

  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) {
      return left.core[i] > right.core[i] ? 1 : -1;
    }
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

export function selectApkAsset(assets: readonly GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const validApks = assets.filter(
    (asset) =>
      typeof asset?.name === 'string' &&
      asset.name.toLowerCase().endsWith('.apk') &&
      typeof asset.browser_download_url === 'string' &&
      asset.browser_download_url.startsWith('https://'),
  );
  if (validApks.length === 0) return null;
  return (
    validApks.find((asset) => asset.name.toLowerCase().includes('mirelune')) ??
    validApks[0] ??
    null
  );
}

export function parseGitHubRelease(
  payload: unknown,
  currentVersion: string,
): AvailableAppUpdate | null {
  if (!payload || typeof payload !== 'object') return null;
  const release = payload as GitHubReleasePayload;
  if (release.draft) return null;

  const tagName = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
  const releaseVersion = normalizeVersion(tagName);
  if (!tagName || !releaseVersion) return null;
  if (compareSemver(releaseVersion, currentVersion) <= 0) return null;

  const apk = selectApkAsset(Array.isArray(release.assets) ? release.assets : []);
  if (!apk) return null;

  const htmlUrl =
    typeof release.html_url === 'string' && release.html_url.startsWith('https://')
      ? release.html_url
      : `${GITHUB_RELEASES_URL}/tag/${encodeURIComponent(tagName)}`;

  return {
    tagName,
    version: releaseVersion,
    title: release.name?.trim() || `Mirelune ${tagName}`,
    notes: release.body?.trim() || '',
    publishedAt: release.published_at ?? null,
    htmlUrl,
    apkUrl: apk.browser_download_url,
    apkName: apk.name,
    apkSize: typeof apk.size === 'number' && apk.size > 0 ? apk.size : null,
    prerelease: Boolean(release.prerelease),
  };
}

export function getInstalledAppVersion(): string {
  const configured = Constants.expoConfig?.version?.trim();
  return configured || '1.0.0';
}

export function getAndroidPackageId(): string {
  const configured = Constants.expoConfig?.android?.package?.trim();
  return configured || 'com.mirelune.mobile';
}

export function canInstallApkInApp(): boolean {
  return Platform.OS === 'android' && !isRunningInExpoGo();
}

export async function fetchLatestGitHubReleaseUpdate(
  currentVersion = getInstalledAppVersion(),
  endpointUrl = GITHUB_LATEST_RELEASE_URL,
): Promise<{ currentVersion: string; update: AvailableAppUpdate | null }> {
  try {
    const response = await axios.get<GitHubReleasePayload>(endpointUrl, {
      timeout: 12000,
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });
    return {
      currentVersion,
      update: parseGitHubRelease(response.data, currentVersion),
    };
  } catch (error) {
    // GitHub returns 404 on /releases/latest until the first non-draft release exists.
    if (isAxiosError(error) && error.response?.status === 404) {
      return { currentVersion, update: null };
    }
    throw error;
  }
}

export function cancelActiveUpdateDownload(): void {
  try {
    activeDownloadTask?.cancel();
  } catch {
    // Ignore cancellation errors if task already settled.
  }
}

export interface ApkInstallRuntime {
  canInstall?: () => boolean;
  createDownloadTask?: typeof File.createDownloadTask;
  cacheDirectory?: typeof Paths.cache;
  startActivityAsync?: typeof IntentLauncher.startActivityAsync;
}

export async function downloadAndInstallUpdate(
  update: AvailableAppUpdate,
  onProgress?: (progress: UpdateDownloadProgress) => void,
  onStage?: (stage: 'downloading' | 'installing') => void,
  runtime?: ApkInstallRuntime,
): Promise<ApkInstallResult> {
  const canInstall = runtime?.canInstall ?? canInstallApkInApp;
  if (!canInstall()) {
    throw new Error(
      Platform.OS === 'android'
        ? 'In-app APK installation requires a standalone Android build instead of Expo Go.'
        : 'In-app APK updates are only available on Android devices.',
    );
  }

  onStage?.('downloading');
  const cacheDir = runtime?.cacheDirectory ?? Paths.cache;
  const createTask = runtime?.createDownloadTask ?? File.createDownloadTask;
  const startActivity = runtime?.startActivityAsync ?? IntentLauncher.startActivityAsync;

  const destination = new File(cacheDir, UPDATE_APK_FILENAME);
  const task = createTask(update.apkUrl, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      const effectiveTotal = totalBytes > 0 ? totalBytes : update.apkSize ?? 0;
      const ratio = effectiveTotal > 0 ? Math.min(1, Math.max(0, bytesWritten / effectiveTotal)) : 0;
      onProgress?.({ bytesWritten, totalBytes: effectiveTotal, ratio });
    },
  });

  activeDownloadTask = task;
  let downloaded: File | null = null;
  try {
    downloaded = await task.downloadAsync();
  } catch (error) {
    try {
      if (destination.exists) destination.delete();
    } catch {
      // Ignore partial file cleanup failures.
    }
    throw error;
  } finally {
    if (activeDownloadTask === task) {
      activeDownloadTask = null;
    }
    try {
      task.release();
    } catch {
      // Ignore already released handles.
    }
  }

  if (!downloaded) {
    return 'canceled';
  }

  const actualSize = downloaded.size;
  if (!actualSize || actualSize <= 0 || (update.apkSize && actualSize !== update.apkSize)) {
    try {
      if (downloaded.exists) downloaded.delete();
    } catch {
      // Ignore partial file cleanup failures.
    }
    throw new Error('Downloaded APK is incomplete. Please try again.');
  }

  onStage?.('installing');
  const result = await startActivity(ANDROID_INSTALL_ACTION, {
    data: downloaded.contentUri,
    type: ANDROID_APK_MIME_TYPE,
    flags: FLAG_GRANT_READ_URI_PERMISSION,
  });

  return result.resultCode === IntentLauncher.ResultCode.Canceled ? 'canceled' : 'launched';
}

export async function openInstallUnknownAppsSettings(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await IntentLauncher.startActivityAsync(
      IntentLauncher.ActivityAction.MANAGE_UNKNOWN_APP_SOURCES,
      { data: `package:${getAndroidPackageId()}` },
    );
  } catch {
    await Linking.openSettings();
  }
}

export async function openReleasePage(url = GITHUB_RELEASES_URL): Promise<void> {
  const target = url.startsWith('https://') ? url : GITHUB_RELEASES_URL;
  await Linking.openURL(target);
}
