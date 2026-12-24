import { Host, Slider } from '@expo/ui';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatDuration, Palette } from '@/constants/theme';
import { audioEngine, supportsEqualizer } from '@/services/audioEngine';
import { adjustBand, BAND_LABELS, presets, soundModes } from '@/services/sound-modes';
import { usePlayerStore } from '@/store/usePlayerStore';

export function SleepStatus() {
  const deadline = usePlayerStore((s) => s.sleepUntil);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return (
    <Text style={[styles.value, deadline ? styles.active : null]}>
      {deadline ? formatDuration(Math.max(0, Math.ceil((deadline - now) / 1000))) : 'Off'}
    </Text>
  );
}

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected && styles.chosen,
        pressed && { opacity: 0.65 },
      ]}
    >
      <Text style={[styles.label, selected && styles.active]}>{label}</Text>
    </Pressable>
  );
}

export function SleepOptions({ back }: { back: () => void }) {
  const active = usePlayerStore((s) => s.sleepUntil !== null);
  const [minutes, setMinutes] = useState(30);
  function select(value: number | null) {
    audioEngine.setSleepTimer(value);
    back();
  }

  return (
    <>
      <View style={styles.row}>
        <Text style={styles.explanation}>
          {active ? 'Playback pauses in' : 'Pause playback after'}
        </Text>
        <SleepStatus />
      </View>
      <View style={styles.grid}>
        {[5, 10, 15, 30, 45, 60, 90, 120].map((value) => (
          <Choice key={value} label={value + ' min'} onPress={() => select(value)} />
        ))}
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>Custom timer</Text>
        <Text style={styles.value}>{minutes} min</Text>
      </View>
      <Host style={styles.slider} seedColor={Palette.primary} accessibilityLabel="Timer in minutes">
        <Slider min={1} max={180} step={1} value={minutes} onValueChange={setMinutes} />
      </Host>
      <View style={styles.row}>
        {active && <Choice label="Cancel timer" onPress={() => select(null)} />}
        <Choice selected label={'Set ' + minutes + ' min'} onPress={() => select(minutes)} />
      </View>
    </>
  );
}

export function SoundOptions() {
  const mode = usePlayerStore((s) => s.soundMode);
  const custom = usePlayerStore((s) => s.customBands);
  const error = usePlayerStore((s) => s.soundError);
  const levels = mode === 'Custom' ? custom : presets[mode];

  if (!supportsEqualizer) {
    return (
      <Text style={styles.explanation}>Sound modes require the Mirelune Android or iOS app.</Text>
    );
  }

  return (
    <>
      <View style={styles.grid}>
        {soundModes.map((name) => (
          <Choice
            key={name}
            label={name}
            selected={mode === name}
            onPress={() => audioEngine.setSoundMode(name)}
          />
        ))}
      </View>
      {error && (
        <Text accessibilityRole="alert" style={{ color: Palette.danger }}>
          The equalizer is unavailable for this audio output. Try another output or choose Balanced.
        </Text>
      )}
      <Text style={styles.explanation}>
        {mode === 'Custom'
          ? 'Your custom settings are saved automatically on this device.'
          : 'Adjust any band to save a custom mode based on this preset.'}
      </Text>
      {BAND_LABELS.map((label, index) => (
        <View key={label} style={styles.row}>
          <Text style={[styles.label, { width: 78 }]}>{label}</Text>
          <Host
            accessibilityLabel={label + ' gain in decibels'}
            colorScheme="dark"
            seedColor={Palette.primary}
            style={[styles.slider, { flex: 1 }]}
          >
            <Slider
              min={-9}
              max={9}
              step={1}
              value={levels[index]}
              onValueChange={(db) =>
                audioEngine.setSoundMode('Custom', adjustBand(levels, index, db))
              }
            />
          </Host>
          <Text style={[styles.value, { width: 52, textAlign: 'right' }]}>
            {levels[index] > 0 ? '+' : ''}
            {levels[index]} dB
          </Text>
        </View>
      ))}
      {mode === 'Custom' && (
        <View style={styles.row}>
          <Choice
            label="Reset custom mode"
            onPress={() => audioEngine.setSoundMode('Custom', presets.Balanced)}
          />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  choice: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 44,
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  chosen: { backgroundColor: Palette.primarySoft, borderColor: Palette.primaryBorder },
  slider: { height: 48 },
  label: { color: Palette.text, fontSize: 14, fontWeight: '600' },
  value: { color: Palette.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  active: { color: Palette.primary, fontWeight: '700' },
  explanation: { color: Palette.textSecondary, fontSize: 14, lineHeight: 20, marginVertical: 6 },
});
