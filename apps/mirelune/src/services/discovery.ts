import NetInfo from '@react-native-community/netinfo';
import Constants from 'expo-constants';
import * as Network from 'expo-network';
import { Platform } from 'react-native';

import { probeServerHealth } from '@/services/api';
import type {
  ConnectionMode,
  ConnectionPreference,
  LanScanProgress,
  ServerHealth,
} from '@/types/music';

export const DEFAULT_SERVER_PORT = 38468;

export interface DiscoveryResult {
  connected: boolean;
  mode: ConnectionMode;
  url: string | null;
  health: ServerHealth | null;
  localIp: string | null;
  networkType: string;
  isWifi: boolean;
  error: string | null;
}

export interface DiscoveryOptions {
  port: number;
  privateServerUrl: string;
  publicServerUrl: string;
  preference: ConnectionPreference;
  scanLan: boolean;
  lowPowerMode?: boolean;
  onProgress?: (progress: LanScanProgress) => void;
}

export function isValidIpv4(ip: string | null | undefined): boolean {
  if (!ip) return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((segment) => {
    if (!/^\d{1,3}$/.test(segment)) return false;
    const num = Number(segment);
    return num >= 0 && num <= 255;
  });
}

export function isPrivateIpv4(ip: string | null | undefined): ip is string {
  if (!ip || !isValidIpv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function normalizePublicServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  // Strip only a port after the host, preserving IPv6 literals and path segments.
  return url.replace(/^(https?:\/\/[^/?#]+):\d+(?=[/?#]|$)/i, '$1');
}

export function normalizeLanServerUrl(raw: string, fallbackPort = DEFAULT_SERVER_PORT): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  const hasScheme = /^https?:\/\//i.test(trimmed);
  const candidate = hasScheme ? trimmed : `http://${trimmed}`;

  // Avoid mutating URL.port because React Native's URL polyfill only defines a getter.
  const match = /^(https?):\/\/([^/:?#]+)(?::(\d+))?([/?#].*)?$/i.exec(candidate);
  if (!match) {
    return candidate;
  }

  const scheme = match[1]!.toLowerCase();
  const hostname = match[2]!.trim();
  const existingPort = match[3];
  const suffix = (match[4] ?? '').replace(/\/+$/, '');
  const shouldAttachPort =
    !existingPort &&
    scheme === 'http' &&
    (isValidIpv4(hostname) || hostname === 'localhost' || hostname.endsWith('.local'));

  const portSegment = existingPort
    ? `:${existingPort}`
    : shouldAttachPort
      ? `:${fallbackPort}`
      : '';
  return `${scheme}://${hostname}${portSegment}${suffix}`;
}

function getMetroDevHostIp(): string | null {
  try {
    const hostUri =
      Constants.expoConfig?.hostUri ??
      (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig
        ?.debuggerHost;
    if (typeof hostUri !== 'string' || !hostUri.trim()) return null;
    const host = hostUri.split(':')[0]?.trim();
    return isValidIpv4(host) ? host : null;
  } catch {
    return null;
  }
}

function buildPriorityLanCandidates(
  port: number,
  privateServerUrl: string,
  localIp: string | null,
): string[] {
  const candidates = new Set<string>();

  if (privateServerUrl.trim()) {
    candidates.add(normalizeLanServerUrl(privateServerUrl, port));
  }

  const metroHost = getMetroDevHostIp();
  if (metroHost) {
    candidates.add(`http://${metroHost}:${port}`);
  }

  if (Platform.OS === 'android') {
    candidates.add(`http://10.0.2.2:${port}`);
    candidates.add(`http://10.0.3.2:${port}`);
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    candidates.add(`http://${window.location.hostname}:${port}`);
  }

  candidates.add(`http://127.0.0.1:${port}`);
  candidates.add(`http://localhost:${port}`);

  if (isPrivateIpv4(localIp)) {
    const prefix = localIp.split('.').slice(0, 3).join('.');
    candidates.add(`http://${prefix}.1:${port}`);
    candidates.add(`http://${prefix}.2:${port}`);
  }

  return Array.from(candidates);
}

function buildSubnetCandidates(localIp: string, port: number, excludeUrls: Set<string>): string[] {
  const parts = localIp.split('.');
  const prefix = parts.slice(0, 3).join('.');
  const selfHost = Number(parts[3]);
  const urls: string[] = [];

  for (let host = 1; host <= 254; host += 1) {
    if (host === selfHost) continue;
    const url = `http://${prefix}.${host}:${port}`;
    if (!excludeUrls.has(url)) {
      urls.push(url);
    }
  }
  return urls;
}

async function probeBatchForFirstMatch(
  urls: string[],
  timeoutMs: number,
  batchSize: number,
  phase: string,
  onProgress?: (progress: LanScanProgress) => void,
  scannedOffset = 0,
  totalCount = urls.length,
): Promise<{ url: string; health: ServerHealth } | null> {
  if (urls.length === 0) return null;

  for (let start = 0; start < urls.length; start += batchSize) {
    const chunk = urls.slice(start, start + batchSize);

    try {
      onProgress?.({
        scanned: scannedOffset + start,
        total: totalCount,
        phase,
        currentHost: chunk[0],
      });
    } catch {
      // Non-fatal UI callback guard
    }

    const result = await new Promise<{ url: string; health: ServerHealth } | null>((resolve) => {
      let pending = chunk.length;
      let resolved = false;

      chunk.forEach((url) => {
        void probeServerHealth(url, timeoutMs)
          .then((health) => {
            if (!resolved && health) {
              resolved = true;
              resolve({ url, health });
              return;
            }
            pending -= 1;
            if (!resolved && pending === 0) {
              resolve(null);
            }
          })
          .catch(() => {
            pending -= 1;
            if (!resolved && pending === 0) {
              resolve(null);
            }
          });
      });
    });

    if (result) {
      try {
        onProgress?.({
          scanned: totalCount,
          total: totalCount,
          phase: 'Connected',
          currentHost: result.url,
        });
      } catch {
        // Non-fatal UI callback guard
      }
      return result;
    }

    if (start + batchSize < urls.length) {
      await new Promise<void>((r) => setTimeout(r, 20));
    }
  }

  return null;
}

async function tryLanDiscovery(options: DiscoveryOptions, localIp: string | null) {
  const { port, privateServerUrl, scanLan, lowPowerMode, onProgress } = options;

  const priorityUrls = buildPriorityLanCandidates(port, privateServerUrl, localIp);
  const prioritySet = new Set(priorityUrls);
  const canScanSubnet = scanLan && Platform.OS !== 'web' && isPrivateIpv4(localIp);
  const subnetUrls = canScanSubnet ? buildSubnetCandidates(localIp, port, prioritySet) : [];
  const totalCount = priorityUrls.length + subnetUrls.length;

  const priorityMatch = await probeBatchForFirstMatch(
    priorityUrls,
    1050,
    Math.min(priorityUrls.length, 6),
    `Checking known LAN hosts on :${port}`,
    onProgress,
    0,
    totalCount,
  );
  if (priorityMatch) {
    return priorityMatch;
  }

  if (subnetUrls.length === 0) {
    return null;
  }

  const batchSize = lowPowerMode ? 6 : 10;
  return probeBatchForFirstMatch(
    subnetUrls,
    650,
    batchSize,
    `Scanning local subnet on :${port}`,
    onProgress,
    priorityUrls.length,
    totalCount,
  );
}

async function tryPublicDiscovery(options: DiscoveryOptions) {
  const cleanPublic = normalizePublicServerUrl(options.publicServerUrl);
  if (!cleanPublic) return null;

  options.onProgress?.({
    scanned: 0,
    total: 1,
    phase: 'Checking saved public server...',
    currentHost: cleanPublic,
  });

  const health = await probeServerHealth(cleanPublic, 3500);
  if (!health) return null;
  return { url: cleanPublic, health };
}

export async function discoverServerConnection(
  options: DiscoveryOptions,
): Promise<DiscoveryResult> {
  try {
    const netState = await NetInfo.fetch().catch(() => null);
    const networkType = String(netState?.type ?? 'unknown');
    const isWifi = networkType === 'wifi' || networkType === 'ethernet';

    let localIp: string | null = null;
    if (Platform.OS !== 'web') {
      try {
        const ip = await Network.getIpAddressAsync();
        localIp = isValidIpv4(ip) && ip !== '0.0.0.0' ? ip : null;
      } catch {
        localIp = null;
      }
    }

    if (netState && netState.isConnected === false) {
      return {
        connected: false,
        mode: 'offline',
        url: null,
        health: null,
        localIp,
        networkType,
        isWifi,
        error: 'No network connection detected. Playing local device songs.',
      };
    }

    const shouldTryPublicFirst =
      options.preference === 'public' ||
      (options.preference === 'auto' &&
        !isWifi &&
        !isPrivateIpv4(localIp) &&
        Boolean(options.publicServerUrl.trim()));

    if (shouldTryPublicFirst) {
      const publicMatch = await tryPublicDiscovery(options);
      if (publicMatch) {
        return {
          connected: true,
          mode: 'public',
          url: publicMatch.url,
          health: publicMatch.health,
          localIp,
          networkType,
          isWifi,
          error: null,
        };
      }
    }

    if (options.preference !== 'public') {
      const lanMatch = await tryLanDiscovery(options, localIp);
      if (lanMatch) {
        return {
          connected: true,
          mode: 'lan',
          url: lanMatch.url,
          health: lanMatch.health,
          localIp,
          networkType,
          isWifi,
          error: null,
        };
      }
    }

    if (!shouldTryPublicFirst && options.preference !== 'private') {
      const publicFallback = await tryPublicDiscovery(options);
      if (publicFallback) {
        return {
          connected: true,
          mode: 'public',
          url: publicFallback.url,
          health: publicFallback.health,
          localIp,
          networkType,
          isWifi,
          error: null,
        };
      }
    }

    return {
      connected: false,
      mode: 'offline',
      url: null,
      health: null,
      localIp,
      networkType,
      isWifi,
      error: options.preference === 'public'
        ? 'No Mirelune server responded at the saved public URL.'
        : `No Mirelune server responded on LAN port ${options.port}${
            options.preference === 'auto' && options.publicServerUrl.trim() ? ' or at the saved public URL' : ''
          }.`,
    };
  } catch (error) {
    return {
      connected: false,
      mode: 'offline',
      url: null,
      health: null,
      localIp: null,
      networkType: 'unknown',
      isWifi: false,
      error: error instanceof Error ? error.message : 'LAN discovery failed safely.',
    };
  }
}
