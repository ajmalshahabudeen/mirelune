import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View,
} from 'react-native';

import { PlaylistForm, PlaylistStatus } from '@/components/playlist-form';
import { Palette } from '@/constants/theme';
import { canSaveOffline } from '@/services/offline-songs';
import { deleteSongs, isDeletionCode, saveSongsOffline } from '@/services/song-actions';
import { usePlaylistStore } from '@/store/playlist-store';
import { useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

export function useSongSelection(tracks: Track[]) {
  const [ids, setIds] = useState(new Set<string>());
  const [progress, setProgress] = useState('');
  const [panel, setPanel] = useState<{ type: 'playlist' | 'delete'; songs: Track[] } | null>(null);
  const chosen = new Map<string, Track>();
  if (ids.size) {
    for (const track of tracks) if (ids.has(track.id)) chosen.set(track.id, track);
  }
  const selected = panel?.songs ?? [...chosen.values()];
  function close() {
    setIds(new Set());
    setPanel(null);
  }
  function toggle(track: Track) {
    if (progress || panel) return;
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(track.id)) next.delete(track.id);
      else next.add(track.id);
      return next;
    });
  }
  return {
    active: selected.length > 0 || !!progress || !!panel,
    selected, ids, progress, setProgress, panel, setPanel, toggle, close,
    start: (track: Track) => setIds(new Set([track.id])),
    all: () => setIds(new Set(tracks.map((track) => track.id))),
  };
}

export type SongSelection = ReturnType<typeof useSongSelection>;

export function DeleteSongsForm({ songs, cancel, done }: {
  songs: Track[];
  cancel: () => void;
  done: () => void;
}) {
  const server = songs.filter((song) => song.source === 'server').length;
  const device = songs.length - server;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const disabled = busy || !songs.length || server > 1000 || (!!server && !isDeletionCode(code));

  async function confirm() {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    try {
      const { removed, failures } = await deleteSongs(songs, code);
      done();
      if (failures.length) {
        Alert.alert(`Deleted ${removed.length} of ${songs.length} songs`, failures.slice(0, 3).join('\n'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete songs.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Delete {songs.length === 1 ? 'this song' : songs.length + ' songs'}?</Text>
      <Text style={styles.note}>
        {device ? `${device} on this device. ` : ''}
        {server ? `${server} on the server for all listeners. ` : ''}
        Only the selected files will be deleted. This cannot be undone in Mirelune.
      </Text>
      {device > 0 && server > 0 && (
        <Text style={styles.note}>Server files are deleted first. Canceling the device prompt won’t restore them.</Text>
      )}
      {songs.slice(0, 3).map((song) => (
        <Text key={song.id} numberOfLines={1} style={styles.label}>
          {song.source === 'server' ? 'Server' : 'Device'} · {song.title}
        </Text>
      ))}
      {songs.length > 3 && <Text style={styles.note}>And {songs.length - 3} more</Text>}
      {server > 1000 ? <Text style={styles.error}>Select up to 1,000 server songs at once.</Text> :
        server > 0 && <>
          <Text style={styles.note}>In Admin, open Music Library → Phone deletion code. Enter the 6 digits within 5 minutes. You have 3 attempts.</Text>
          <TextInput accessibilityLabel="Phone deletion code" keyboardType="number-pad" autoCorrect={false}
            placeholder="6-digit code" placeholderTextColor={Palette.textMuted} maxLength={6}
            style={styles.input} value={code} editable={!busy} onChangeText={(value) => {
              setError('');
              setCode(value.replace(/[^0-9]/g, ''));
            }} />
          {(/[^1-6]/.test(code) || new Set(code).size !== code.length) && (
            <Text accessibilityRole="alert" style={styles.error}>Use each digit from 1 to 6 once.</Text>
          )}
        </>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.row}>
        <Pressable style={styles.button} disabled={busy} onPress={cancel}><Text style={styles.label}>Cancel</Text></Pressable>
        <Pressable disabled={disabled} style={[styles.button, { flexShrink: 1, backgroundColor: Palette.danger, opacity: disabled ? 0.45 : 1 }]}
          onPress={() => void confirm()}>
          <Text style={styles.label}>{busy ? 'Deleting…' : 'Delete permanently'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function PlaylistPicker({ songs, done }: { songs: Track[]; done: () => void }) {
  const playlists = useVisiblePlaylists();
  const { status, saving, addTracksToPlaylist } = usePlaylistStore();
  const copies = useLibraryStore((s) => s.offlineCopies);
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Add {songs.length} to playlist</Text>
      <PlaylistStatus />
      {status === 'ready' && <>
        <PlaylistForm track={songs} onClose={done} />
        {playlists.map((list) => (
          <Pressable key={list.id} disabled={saving} style={styles.button} onPress={async () => {
            if (await addTracksToPlaylist(list.id, songs, copies)) done();
          }}>
            <Text style={styles.label}>{list.name}</Text>
          </Pressable>
        ))}
      </>}
    </View>
  );
}

export function SelectionBar({ selection }: { selection: SongSelection }) {
  const { selected, panel, setPanel, progress, setProgress, close } = selection;
  const canDownload = canSaveOffline && selected.some((t) => t.source === 'server');
  function cancel() { setPanel(null); }
  async function download() {
    const failed = await saveSongsOffline(selected, (i, total) => setProgress(`Saving ${i} of ${total}…`));
    setProgress('');
    close();
    if (failed.length) Alert.alert('Some songs could not be saved', failed.slice(0, 4).map((t) => t.title).join('\n'));
  }
  if (!selection.active) return null;
  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <Text style={[styles.heading, { flex: 1 }]}>{progress || selected.length + ' selected'}</Text>
        {!progress && <>
          <Pressable hitSlop={8} onPress={selection.all}><Text style={styles.label}>Select all</Text></Pressable>
          <Pressable accessibilityLabel="Exit selection" hitSlop={8} onPress={close}>
            <Ionicons name="close" color={Palette.text} size={22} />
          </Pressable>
        </>}
      </View>
      {!progress && <View style={styles.row}>
        <Action icon="heart-outline" label="Like" run={() => {
          useLibraryStore.getState().likeTracks(selected);
          close();
        }} />
        <Action icon="add-circle-outline" label="Playlist" run={() => setPanel({ type: 'playlist', songs: selected })} />
        {canDownload && <Action icon="download-outline" label="Offline save" run={() => void download()} />}
        <Action icon="trash-outline" label="Delete" run={() => setPanel({ type: 'delete', songs: selected })} danger />
      </View>}
      {panel && <Modal visible transparent animationType="fade" onRequestClose={cancel}>
        <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView style={styles.sheet} keyboardShouldPersistTaps="handled">
            {panel.type === 'delete' ? <DeleteSongsForm songs={selected} cancel={cancel} done={close} /> : <>
              <PlaylistPicker songs={selected} done={close} />
              <Pressable style={styles.button} onPress={cancel}><Text style={styles.label}>Cancel</Text></Pressable>
            </>}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>}
    </View>
  );
}

function Action({ icon, label, run, danger }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; run: () => void; danger?: boolean;
}) {
  const color = danger ? Palette.danger : Palette.text;
  return <Pressable accessibilityRole="button" style={styles.action} onPress={run}>
    <Ionicons name={icon} size={19} color={color} />
    <Text style={[styles.label, { color }]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bar: { paddingHorizontal: 16, paddingVertical: 10, gap: 10, backgroundColor: Palette.surfaceElevated },
  heading: { color: Palette.text, fontWeight: '700', fontSize: 17 },
  label: { color: Palette.text, fontWeight: '600', fontSize: 13 },
  note: { color: Palette.textSecondary, lineHeight: 20, fontSize: 14 },
  error: { color: Palette.danger },
  button: { padding: 13, borderRadius: 12, backgroundColor: Palette.surface, alignItems: 'center' },
  action: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 4 },
  input: { backgroundColor: Palette.surface, padding: 12, borderRadius: 10, color: Palette.text },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' },
  sheet: { flexGrow: 0, maxHeight: '85%', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    backgroundColor: Palette.surfaceElevated, paddingHorizontal: 20, paddingVertical: 26 },
  panel: { gap: 12, paddingVertical: 12, paddingBottom: 30 },
});
