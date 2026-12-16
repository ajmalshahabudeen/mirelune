import { normalizeIncomingSystemPath } from '@/services/auth-navigation';

export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}) {
  return normalizeIncomingSystemPath({ path, initial });
}
