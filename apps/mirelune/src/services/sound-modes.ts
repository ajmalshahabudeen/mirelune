export const BAND_LABELS = ['60 Hz', '240 Hz', '960 Hz', '3.84 kHz', '15.36 kHz'];

export const presets = {
  Balanced: [0, 0, 0, 0, 0],
  'Bass boost': [6, 3, 0, 0, 0],
  'Clear vocals': [-3, -1, 3, 4, 1],
  'Treble boost': [0, 0, 0, 2, 5],
  Acoustic: [2, 1, 0, 2, 3],
  Rock: [4, 1, -2, 3, 4],
  Electronic: [5, 2, -1, 1, 4],
  Warm: [3, 2, 0, -1, -3],
};

export type SoundMode = keyof typeof presets | 'Custom';
export const soundModes: SoundMode[] = [
  ...(Object.keys(presets) as (keyof typeof presets)[]),
  'Custom',
];

export function adjustBand(levels: number[], index: number, db: number) {
  if (!Number.isFinite(db)) return levels;
  const bounded = Math.round(Math.max(-9, Math.min(9, db)));
  return levels.map((level, i) => (i === index ? bounded : level));
}
