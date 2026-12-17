import React, { useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Palette } from '@/constants/theme';
import { usePlaylistStore } from '@/store/playlist-store';
import type { Track, UserPlaylist } from '@/types/music';

export function PlaylistStatus() {
  const { status, error, load } = usePlaylistStore();
  if (status === 'loading') return <ActivityIndicator color={Palette.primary} />;
  if (!error) return null;
  return (
    <View style={styles.row}>
      <Text accessibilityRole="alert" style={{ color: Palette.danger, flex: 1 }}>
        {error}
      </Text>
      {status === 'error' ? (
        <Pressable onPress={() => void load()} style={styles.button}>
          <Text style={styles.label}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function PlaylistForm({
  playlist,
  track,
  onClose,
}: {
  playlist?: UserPlaylist;
  track?: Track | Track[];
  onClose?: () => void;
}) {
  const { createPlaylist, renamePlaylist, saving } = usePlaylistStore();
  const [name, setName] = useState(playlist?.name ?? '');
  const disabled = saving || !name.trim();

  async function submit() {
    if (disabled) return;
    const saved = playlist
      ? await renamePlaylist(playlist.id, name)
      : await createPlaylist(name, track);
    if (saved) {
      Keyboard.dismiss();
      setName('');
      onClose?.();
    }
  }

  return (
    <View style={styles.row}>
      <TextInput
        accessibilityLabel="Playlist name"
        value={name}
        onChangeText={setName}
        autoFocus={!!playlist}
        selectTextOnFocus={!!playlist}
        editable={!saving}
        placeholder="New playlist name"
        placeholderTextColor={Palette.textMuted}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        style={styles.input}
      />
      {playlist ? (
        <Pressable disabled={saving} onPress={onClose} hitSlop={6}>
          <Text style={{ color: Palette.textSecondary }}>Cancel</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => void submit()}
        disabled={disabled}
        style={[styles.button, disabled && { opacity: 0.5 }]}
      >
        <Text style={styles.label}>{playlist ? 'Save' : 'Create'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Palette.text,
    fontSize: 14,
    minHeight: 44,
  },
  button: {
    backgroundColor: Palette.primary,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    minHeight: 44,
  },
  label: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
