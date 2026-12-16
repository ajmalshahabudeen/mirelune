import { afterAll, beforeEach, expect, test } from 'bun:test';
import axios from 'axios';
import { blobatar } from 'blobatar';

import {
  loginSchema,
  registerSchema,
  twoFactorSchema,
} from '../src/services/auth-validation';
import {
  deriveAdminUrlCandidates,
  normalizeAdminServerUrl,
  probeAdminHealth,
  resolveAdminServerFromCandidates,
} from '../src/services/admin-urls';

const originalAdapter = axios.defaults.adapter;
const probedUrls = [];
axios.defaults.adapter = async (config) => {
  const fullUrl = axios.getUri(config);
  probedUrls.push(fullUrl);
  if (
    config.baseURL === 'http://192.168.1.50:38466' ||
    config.baseURL === 'https://device.tailnet.ts.net'
  ) {
    return {
      config,
      status: 200,
      data: {
        ok: true,
        service: 'mirelune-admin',
        port: 38466,
        googleOAuthEnabled: true,
      },
    };
  }
  return { config, status: 404, data: { ok: false } };
};

afterAll(() => {
  axios.defaults.adapter = originalAdapter;
});

beforeEach(() => {
  probedUrls.length = 0;
});

test('auth validation schemas validate login, registration, and 2FA inputs', () => {
  expect(loginSchema.safeParse({ identifier: 'ajmal', password: 'secret' }).success).toBe(true);
  expect(loginSchema.safeParse({ identifier: ' ', password: 'secret' }).success).toBe(false);

  const goodRegister = registerSchema.safeParse({
    name: 'Ajmal Shahabudeen',
    username: 'ajmal_01',
    email: 'AJMAL@EXAMPLE.COM',
    password: 'password123',
    confirmPassword: 'password123',
  });
  expect(goodRegister.success).toBe(true);
  if (goodRegister.success) {
    expect(goodRegister.data.email).toBe('ajmal@example.com');
  }

  const mismatch = registerSchema.safeParse({
    name: 'Ajmal',
    username: 'ajmal',
    email: 'ajmal@example.com',
    password: 'password123',
    confirmPassword: 'different123',
  });
  expect(mismatch.success).toBe(false);

  const badUsername = registerSchema.safeParse({
    name: 'Ajmal',
    username: 'ajmal@bad',
    email: 'ajmal@example.com',
    password: 'password123',
    confirmPassword: 'password123',
  });
  expect(badUsername.success).toBe(false);

  expect(twoFactorSchema.safeParse({ code: '123456' }).success).toBe(true);
  expect(twoFactorSchema.safeParse({ code: '12ab' }).success).toBe(false);
});

test('admin URL normalization and discovery resolve LAN :38466 and public origins', async () => {
  expect(normalizeAdminServerUrl('192.168.1.50')).toBe('http://192.168.1.50:38466');
  expect(normalizeAdminServerUrl('device.tailnet.ts.net/')).toBe('https://device.tailnet.ts.net');
  expect(normalizeAdminServerUrl('http://10.0.2.2:38466/')).toBe('http://10.0.2.2:38466');

  const candidatesLan = deriveAdminUrlCandidates({
    activeFastApiUrl: 'http://192.168.1.50:38468',
    publicServerUrl: 'https://device.tailnet.ts.net/music',
    adminPort: 38466,
  });
  expect(candidatesLan[0]).toBe('http://192.168.1.50:38466');
  expect(candidatesLan).toContain('https://device.tailnet.ts.net');

  const resolvedLan = await resolveAdminServerFromCandidates(candidatesLan);
  expect(resolvedLan?.url).toBe('http://192.168.1.50:38466');
  expect(resolvedLan?.health.googleOAuthEnabled).toBe(true);

  const candidatesPublic = deriveAdminUrlCandidates({
    publicServerUrl: 'https://device.tailnet.ts.net/music',
    adminPort: 38466,
  });
  const resolvedPublic = await resolveAdminServerFromCandidates(candidatesPublic);
  expect(resolvedPublic?.url).toBe('https://device.tailnet.ts.net');

  expect(await probeAdminHealth('http://192.0.2.1:38466')).toBeNull();
});

test('blobatar generates deterministic SVGs per username and distinct SVGs for different seeds', () => {
  const first = blobatar('ajmal');
  const second = blobatar('ajmal');
  const guest = blobatar('mirelune-guest-abc123');
  expect(first).toBe(second);
  expect(first).not.toBe(guest);
});
