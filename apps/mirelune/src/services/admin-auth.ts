import { expoClient } from '@better-auth/expo/client';
import { twoFactorClient, usernameClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  DEFAULT_ADMIN_PORT,
  deriveAdminUrlCandidates,
  normalizeAdminServerUrl,
  probeAdminHealth,
  resolveAdminServerFromCandidates,
  type AdminHealth,
} from '@/services/admin-urls';

export {
  DEFAULT_ADMIN_PORT,
  deriveAdminUrlCandidates,
  normalizeAdminServerUrl,
  probeAdminHealth,
  type AdminHealth,
};

export interface MobileAuthUser {
  id: string;
  name: string;
  email: string;
  username?: string | null;
  displayUsername?: string | null;
  image?: string | null;
  role?: string | null;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean | null;
}

export interface MobileAuthSession {
  id: string;
  userId?: string;
  expiresAt?: string | Date;
}

type ExpoStorageCompatible = {
  getItem: (key: string) => string | null;
  getItemAsync: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => void;
  setItemAsync: (key: string, value: string) => Promise<void>;
};

const webMemoryStore = new Map<string, string>();

const webSafeStorage: ExpoStorageCompatible = {
  getItem(key) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        return window.localStorage.getItem(key);
      } catch {
        // Ignore storage restrictions
      }
    }
    return webMemoryStore.get(key) ?? null;
  },
  async getItemAsync(key) {
    return webSafeStorage.getItem(key);
  },
  setItem(key, value) {
    webMemoryStore.set(key, value);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Ignore storage restrictions
      }
    }
  },
  async setItemAsync(key, value) {
    webSafeStorage.setItem(key, value);
  },
};

const authStorage: ExpoStorageCompatible = Platform.OS === 'web' ? webSafeStorage : SecureStore;

function getMetroDevHostIp(): string | null {
  try {
    const hostUri =
      Constants.expoConfig?.hostUri ??
      (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig
        ?.debuggerHost;
    if (typeof hostUri !== 'string' || !hostUri.trim()) return null;
    const host = hostUri.split(':')[0]?.trim();
    return host || null;
  } catch {
    return null;
  }
}

export async function resolveAdminServer(opts: {
  savedAdminUrl?: string;
  activeFastApiUrl?: string | null;
  privateServerUrl?: string;
  publicServerUrl?: string;
  adminPort?: number;
}): Promise<{ url: string; health: AdminHealth } | null> {
  const metroHost = getMetroDevHostIp();
  const candidates = deriveAdminUrlCandidates({
    ...opts,
    extraHosts: metroHost ? [metroHost] : [],
    platformOs: Platform.OS,
    webHostname:
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location?.hostname ?? null
        : null,
  });
  return resolveAdminServerFromCandidates(candidates);
}

function createMobileAuthClient(adminBaseUrl: string) {
  const cleanBase = adminBaseUrl.trim().replace(/\/+$/, '');
  return createAuthClient({
    baseURL: `${cleanBase}/api/auth`,
    fetchOptions: {
      headers: {
        'x-mirelune-client': 'mobile',
      },
    },
    plugins: [
      expoClient({
        scheme: 'mirelune',
        storagePrefix: 'mirelune',
        storage: authStorage,
      }),
      usernameClient(),
      twoFactorClient(),
    ],
  });
}

export type MobileAuthClient = ReturnType<typeof createMobileAuthClient>;

const clientCache = new Map<string, MobileAuthClient>();

export function getMobileAuthClient(adminBaseUrl: string): MobileAuthClient {
  const cleanBase = adminBaseUrl.trim().replace(/\/+$/, '');
  const existing = clientCache.get(cleanBase);
  if (existing) return existing;
  const created = createMobileAuthClient(cleanBase);
  clientCache.set(cleanBase, created);
  return created;
}
