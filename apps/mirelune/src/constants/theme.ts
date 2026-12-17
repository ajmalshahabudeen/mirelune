import { Platform } from 'react-native';

export const Palette = {
  bg: '#000000',
  surface: 'rgba(255, 255, 255, 0.03)',
  surfaceElevated: 'rgba(0, 0, 0, 0.62)',
  card: 'rgba(255, 255, 255, 0.06)',
  cardPressed: 'rgba(255, 255, 255, 0.11)',
  border: 'rgba(255, 255, 255, 0.11)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  text: '#FAFAFC',
  textSecondary: '#A1A6B3',
  textMuted: '#6E7382',
  /** Matches Mirelune crimson-to-ember logo */
  primary: '#F94E26',
  primaryDeep: '#E11D48',
  primarySoft: 'rgba(249, 78, 38, 0.16)',
  /** Spotify-style connection & playback green */
  emerald: '#1ED760',
  emeraldSoft: 'rgba(30, 215, 96, 0.14)',
  /** Device local badge blue-cyan */
  sky: '#38BDF8',
  skySoft: 'rgba(56, 189, 248, 0.14)',
  amber: '#F59E0B',
  amberSoft: 'rgba(245, 158, 11, 0.15)',
  danger: '#FB7185',
  dangerSoft: 'rgba(251, 113, 133, 0.15)',
  glass: 'rgba(0, 0, 0, 0.82)',
  glassCard: 'rgba(0, 0, 0, 0.62)',
  glassControl: 'rgba(255, 255, 255, 0.05)',
  glassInput: 'rgba(255, 255, 255, 0.035)',
  glassSheet: 'rgba(0, 0, 0, 0.78)',
  glassSheetBackdrop: 'rgba(0, 0, 0, 0.56)',
  glassSheetBorder: 'rgba(255, 255, 255, 0.14)',
  tabBar: 'rgba(0, 0, 0, 0.88)',
} as const;

/** Exact dark-mode OKLCH equivalents from apps/admin (@workspace/ui globals.css) */
export const AdminAuthColors = {
  background: '#090b0c',
  card: '#161b1d',
  cardInner: '#101315',
  foreground: '#f9fbfb',
  primary: '#ca3500',
  primaryDark: '#9f2d00',
  primaryBright: '#ff6900',
  primarySoft: 'rgba(202, 53, 0, 0.14)',
  primaryBorder: 'rgba(202, 53, 0, 0.35)',
  primaryForeground: '#fff7ed',
  secondary: '#27272a',
  secondaryForeground: '#fafafa',
  muted: '#1d2326',
  mutedForeground: '#9ca8ab',
  destructive: '#ff6467',
  destructiveBg: 'rgba(255, 100, 103, 0.10)',
  destructiveBorder: 'rgba(255, 100, 103, 0.32)',
  border: 'rgba(255, 255, 255, 0.10)',
  inputBorder: 'rgba(255, 255, 255, 0.15)',
  inputFocusBorder: '#ca3500',
} as const;

export const Colors = {
  light: {
    text: Palette.text,
    background: Palette.bg,
    backgroundElement: Palette.surfaceElevated,
    backgroundSelected: Palette.card,
    textSecondary: Palette.textSecondary,
  },
  dark: {
    text: Palette.text,
    background: Palette.bg,
    backgroundElement: Palette.surfaceElevated,
    backgroundSelected: Palette.card,
    textSecondary: Palette.textSecondary,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 82, android: 78, default: 74 });
export const MiniPlayerHeight = 64;
export const MaxContentWidth = 960;

const ARTWORK_GRADIENTS: readonly [string, string, string][] = [
  ['#F94E26', '#9F1239', '#140910'],
  ['#E11D48', '#6D28D9', '#0B0B18'],
  ['#0EA5E9', '#1D4ED8', '#090F24'],
  ['#10B981', '#047857', '#071713'],
  ['#F59E0B', '#B45309', '#191007'],
  ['#EC4899', '#9D174D', '#170812'],
  ['#8B5CF6', '#4338CA', '#0E0B1D'],
  ['#14B8A6', '#0F766E', '#071717'],
];

export function getArtworkGradient(seed: string): readonly [string, string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ARTWORK_GRADIENTS[hash % ARTWORK_GRADIENTS.length] ?? ARTWORK_GRADIENTS[0];
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}
