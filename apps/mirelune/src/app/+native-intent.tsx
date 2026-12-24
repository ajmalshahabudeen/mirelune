import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';

import { normalizeIncomingSystemPath } from '@/services/auth-navigation';
import { sharedContentPath } from '@/services/song-links';

export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}) {
  const normalized = normalizeIncomingSystemPath({ path, initial });
  if (normalized !== '/expo-sharing' && normalized !== '/expo-sharing/') return normalized;
  try {
    const payloads = getSharedPayloads();
    clearSharedPayloads();
    return sharedContentPath(payloads, Date.now());
  } catch {
    return sharedContentPath([], Date.now());
  }
}
