export interface AuthNavigationRouter {
  dismissTo?: (href: '/(tabs)/settings') => void;
  replace: (href: '/(tabs)/settings') => void;
}

const SETTINGS_ROUTE = '/(tabs)/settings' as const;

/**
 * Exit the auth stack back to Settings without issuing POP_TO_TOP or duplicate
 * dismissals when multiple auth screens remain mounted or an OAuth redirect races.
 */
export function completeAuthNavigation(
  router: AuthNavigationRouter,
  hasNavigatedRef: { current: boolean },
): boolean {
  if (hasNavigatedRef.current) {
    return false;
  }
  hasNavigatedRef.current = true;
  if (typeof router.dismissTo === 'function') {
    router.dismissTo(SETTINGS_ROUTE);
  } else {
    router.replace(SETTINGS_ROUTE);
  }
  return true;
}

function stripCookieQueryParam(rawUrl: string): string {
  const hashIndex = rawUrl.indexOf('#');
  const hashPart = hashIndex >= 0 ? rawUrl.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex < 0) {
    return rawUrl;
  }

  const base = beforeHash.slice(0, queryIndex);
  const query = beforeHash.slice(queryIndex + 1);
  if (!query) {
    return `${base}${hashPart}`;
  }

  const kept = query
    .split('&')
    .filter((part) => part.length > 0 && !part.startsWith('cookie='));

  return kept.length > 0 ? `${base}?${kept.join('&')}${hashPart}` : `${base}${hashPart}`;
}

/**
 * Sanitize incoming native deep links (e.g. Better Auth OAuth callbacks) before
 * Expo Router seeds or updates navigation state.
 */
export function normalizeIncomingSystemPath({
  path,
}: {
  path: string;
  initial?: boolean;
}): string {
  try {
    if (typeof path !== 'string') {
      return '/';
    }
    const trimmed = path.trim();
    if (!trimmed) {
      return '/';
    }
    if (trimmed.includes('expo-development-client')) {
      return trimmed;
    }

    const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
    if (!schemeMatch) {
      return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    }

    const scheme = schemeMatch[1].toLowerCase();
    const cleanedUrl = stripCookieQueryParam(trimmed);

    if (scheme === 'exp' || scheme === 'exps' || scheme === 'http' || scheme === 'https') {
      return cleanedUrl;
    }

    if (scheme === 'mirelune') {
      const rest = cleanedUrl.slice('mirelune://'.length);
      const qOrHashIndex = rest.search(/[?#]/);
      const rawPathPart = qOrHashIndex >= 0 ? rest.slice(0, qOrHashIndex) : rest;
      const suffix = qOrHashIndex >= 0 ? rest.slice(qOrHashIndex) : '';
      const normalizedPath = `/${rawPathPart.replace(/^\/+/, '')}`;
      return `${normalizedPath}${suffix}`;
    }

    return '/';
  } catch {
    return '/';
  }
}
