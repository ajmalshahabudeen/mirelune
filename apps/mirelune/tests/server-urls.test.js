import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import axios from 'axios';
import { buildStreamUrl } from '../src/services/api';

mock.module('expo-constants', () => ({ default: {} }));
mock.module('expo-battery', () => ({ BatteryState: { UNKNOWN: 0 } }));
mock.module('expo-network', () => ({ getIpAddressAsync: async () => '0.0.0.0' }));
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('@react-native-community/netinfo', () => ({
  default: { fetch: async () => ({ type: 'wifi', isConnected: true }) },
}));
let storedSettings = null;
mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async () => storedSettings,
    setItem: async (_, value) => { storedSettings = value; },
  },
}));

const { useSettingsStore } = await import('../src/store/useSettingsStore');
const { useConnectionStore } = await import('../src/store/useConnectionStore');
const { discoverServerConnection, normalizePublicServerUrl } = await import('../src/services/discovery');

const requests = [];
const originalAdapter = axios.defaults.adapter;
axios.defaults.adapter = async (config) => {
  requests.push(axios.getUri(config));
  const ok = config.baseURL.startsWith('https://') || config.baseURL === 'http://203.0.113.9';
  return { config, status: 200, data: { ok, service: 'mirelune-fastapi' } };
};
afterAll(() => { axios.defaults.adapter = originalAdapter; });

beforeEach(() => {
  useConnectionStore.getState().disconnect();
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  requests.length = 0;
});

test('public URLs drop explicit ports without changing paths or IPv6 addresses', () => {
  expect(normalizePublicServerUrl('https://device.tailnet.ts.net')).toBe('https://device.tailnet.ts.net');
  expect(normalizePublicServerUrl('music.example:8443/')).toBe('https://music.example');
  expect(normalizePublicServerUrl('https://[2001:db8::1]:443/music:42')).toBe('https://[2001:db8::1]/music:42');
  expect(normalizePublicServerUrl('http://localhost:8080')).toBe('http://localhost');
  expect(normalizePublicServerUrl('  ')).toBe('');
});

test('previously saved public ports are cleared before reconnect without changing LAN settings', async () => {
  storedSettings = JSON.stringify({
    version: 0,
    state: {
      publicServerUrl: 'https://device.tailnet.ts.net:38468',
      privateServerUrl: 'http://192.168.1.10:8080',
      connectionPreference: 'public',
    },
  });
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState().publicServerUrl).toBe('https://device.tailnet.ts.net');
  expect(useSettingsStore.getState().privateServerUrl).toBe('http://192.168.1.10:8080');
  expect(JSON.parse(storedSettings).state.publicServerUrl).toBe('https://device.tailnet.ts.net');
  await useConnectionStore.getState().checkServer();
  expect(requests[0]).toBe('https://device.tailnet.ts.net/health');
});

test('public save, health checks and reconnect ignore the LAN port, even for an HTTP IP', async () => {
  const server = 'http://203.0.113.9';
  const settings = useSettingsStore.getState();
  const connection = useConnectionStore.getState();
  settings.setServerPort(8080);
  settings.setConnectionPreference('public');
  expect(await connection.testAndSaveUrl(`${server}:38468`, 'public')).toBe(true);
  expect(useSettingsStore.getState().publicServerUrl).toBe(server);
  connection.disconnect();
  settings.setServerPort(9090);
  expect(await connection.connectAndScan()).toBe(server);
  expect(requests).toContain(`${server}/health`);
  expect(requests.every((url) => url.startsWith(`${server}/`))).toBe(true);
});

test('LAN discovery uses the selected port and public fallback preserves the HTTPS path', async () => {
  const server = 'https://device.tailnet.ts.net/music';
  const result = await discoverServerConnection({
    privateServerUrl: '192.168.1.10',
    publicServerUrl: ' https://device.tailnet.ts.net:38468/music/ ',
    preference: 'auto',
    scanLan: false,
    port: 8080,
  });
  expect(requests).toContain('http://192.168.1.10:8080/health');
  expect(requests.at(-1)).toBe(`${server}/health`);
  expect(result.mode).toBe('public');
  expect(result.url).toBe(server);
  expect(buildStreamUrl(result.url, 42)).toBe(`${server}/api/tracks/42/stream`);
});

test('haptic feedback defaults to off and migrates legacy v0 settings to off once', async () => {
  expect(useSettingsStore.getState().hapticsEnabled).toBe(false);

  storedSettings = JSON.stringify({
    version: 0,
    state: {
      hapticsEnabled: true,
      serverPort: 38468,
    },
  });
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState().hapticsEnabled).toBe(false);
  expect(JSON.parse(storedSettings).version).toBe(1);

  useSettingsStore.getState().setHapticsEnabled(true);
  await Promise.resolve();
  expect(useSettingsStore.getState().hapticsEnabled).toBe(true);
  expect(JSON.parse(storedSettings).state.hapticsEnabled).toBe(true);

  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  await Promise.resolve();
  storedSettings = JSON.stringify({
    version: 1,
    state: {
      hapticsEnabled: true,
      serverPort: 38468,
    },
  });
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState().hapticsEnabled).toBe(true);
});
