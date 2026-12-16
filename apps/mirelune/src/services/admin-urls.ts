import { create as createAxios } from 'axios';

export const DEFAULT_ADMIN_PORT = 38466;

export interface AdminHealth {
  ok: boolean;
  service: string;
  port: number;
  apiUrl?: string;
  googleOAuthEnabled: boolean;
}

function isValidIpv4(ip: string | null | undefined): boolean {
  if (!ip) return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((segment) => {
    if (!/^\d{1,3}$/.test(segment)) return false;
    const num = Number(segment);
    return num >= 0 && num <= 255;
  });
}

function isPrivateIpv4(ip: string | null | undefined): boolean {
  if (!ip || !isValidIpv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isLocalLikeHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '10.0.2.2' ||
    lower === '10.0.3.2' ||
    lower.endsWith('.local') ||
    isPrivateIpv4(lower)
  );
}

export function normalizeAdminServerUrl(raw: string, fallbackPort = DEFAULT_ADMIN_PORT): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  const hasScheme = /^https?:\/\//i.test(trimmed);
  const guessedScheme =
    /^[\d.]+(:\d+)?([/?#].*)?$/.test(trimmed) ||
    /^(localhost|[^/?#]+\.local)(:\d+)?([/?#].*)?$/i.test(trimmed)
      ? 'http://'
      : 'https://';
  const candidate = hasScheme ? trimmed : `${guessedScheme}${trimmed}`;

  const match = /^(https?):\/\/([^/:?#]+)(?::(\d+))?([/?#].*)?$/i.exec(candidate);
  if (!match) {
    return candidate;
  }

  const scheme = match[1]!.toLowerCase();
  const hostname = match[2]!.trim();
  const existingPort = match[3];
  const suffix = (match[4] ?? '').replace(/\/+$/, '');

  const shouldAttachPort = !existingPort && scheme === 'http' && isLocalLikeHostname(hostname);
  const portSegment = existingPort ? `:${existingPort}` : shouldAttachPort ? `:${fallbackPort}` : '';
  return `${scheme}://${hostname}${portSegment}${suffix}`;
}

function deriveFromMusicUrl(musicUrl: string, adminPort: number): string[] {
  const trimmed = musicUrl.trim();
  if (!trimmed) return [];
  const match = /^(https?):\/\/([^/:?#]+)(?::(\d+))?([/?#].*)?$/i.exec(trimmed);
  if (!match) return [];

  const scheme = match[1]!.toLowerCase();
  const hostname = match[2]!.trim();
  const existingPort = match[3];
  const suffix = (match[4] ?? '').replace(/\/+$/, '');

  const derived: string[] = [];
  if (isLocalLikeHostname(hostname) || scheme === 'http') {
    derived.push(`http://${hostname}:${adminPort}`);
  } else {
    if (suffix && suffix !== '/') {
      derived.push(`${scheme}://${hostname}${existingPort ? `:${existingPort}` : ''}`);
    }
    derived.push(`${scheme}://${hostname}:${adminPort}`);
  }
  return derived;
}

export function deriveAdminUrlCandidates(opts: {
  savedAdminUrl?: string;
  activeFastApiUrl?: string | null;
  privateServerUrl?: string;
  publicServerUrl?: string;
  adminPort?: number;
  extraHosts?: string[];
  platformOs?: string;
  webHostname?: string | null;
}): string[] {
  const adminPort =
    opts.adminPort && Number.isFinite(opts.adminPort) && opts.adminPort > 0
      ? Math.floor(opts.adminPort)
      : DEFAULT_ADMIN_PORT;
  const candidates = new Set<string>();

  const add = (value: string) => {
    const clean = value.trim().replace(/\/+$/, '');
    if (clean && /^https?:\/\//i.test(clean)) {
      candidates.add(clean);
    }
  };

  if (opts.savedAdminUrl?.trim()) {
    add(normalizeAdminServerUrl(opts.savedAdminUrl, adminPort));
  }

  for (const source of [opts.activeFastApiUrl, opts.privateServerUrl, opts.publicServerUrl]) {
    if (!source?.trim()) continue;
    for (const candidate of deriveFromMusicUrl(source, adminPort)) {
      add(candidate);
    }
  }

  for (const host of opts.extraHosts ?? []) {
    if (isValidIpv4(host)) {
      add(`http://${host}:${adminPort}`);
    }
  }

  if (opts.platformOs === 'android') {
    add(`http://10.0.2.2:${adminPort}`);
    add(`http://10.0.3.2:${adminPort}`);
  }

  if (opts.platformOs === 'web' && opts.webHostname) {
    add(`http://${opts.webHostname}:${adminPort}`);
  }

  add(`http://127.0.0.1:${adminPort}`);
  add(`http://localhost:${adminPort}`);

  return Array.from(candidates);
}

export async function probeAdminHealth(
  baseUrl: string,
  timeoutMs = 2500,
): Promise<AdminHealth | null> {
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl.trim())) {
    return null;
  }
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  try {
    const client = createAxios({
      baseURL: cleanBase,
      timeout: timeoutMs,
      headers: { Accept: 'application/json' },
    });
    const { data } = await client.get<Partial<AdminHealth>>('/api/health');
    if (data?.ok === true && data.service === 'mirelune-admin') {
      return {
        ok: true,
        service: 'mirelune-admin',
        port: Number(data.port ?? DEFAULT_ADMIN_PORT),
        apiUrl: typeof data.apiUrl === 'string' ? data.apiUrl : undefined,
        googleOAuthEnabled: Boolean(data.googleOAuthEnabled),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveAdminServerFromCandidates(
  candidates: string[],
): Promise<{ url: string; health: AdminHealth } | null> {
  for (const candidate of candidates) {
    const health = await probeAdminHealth(candidate, 2400);
    if (health) {
      return { url: candidate, health };
    }
  }
  return null;
}
