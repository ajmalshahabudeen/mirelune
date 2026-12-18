import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import React, { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePlayingIndex } from '@/components/playback-highlight';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { BottomTabInset, MiniPlayerHeight, Palette } from '@/constants/theme';
import { useSongListRef } from '@/hooks/use-song-list-ref';
import { audioEngine } from '@/services/audioEngine';
import { useConnectionStore } from '@/store/useConnectionStore';
import { preferDeviceTracks } from '@/services/combined-tracks';
import { isTrackVisible } from '@/services/device-library';
import { useCatalog, useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

type SearchScope = 'all' | 'server' | 'device';

const CATEGORY_CARDS = [
  { id: 'device', label: 'Device Storage', hint: 'Offline audio files', colors: ['#0284C7', '#1E3A8A'] as const, query: '', scope: 'device' as SearchScope },
  { id: 'flac', label: 'Lossless FLAC', hint: 'Hi-res studio masters', colors: ['#EA580C', '#9A3412'] as const, query: '.flac', scope: 'all' as SearchScope },
  { id: 'mp3', label: 'MP3 Archive', hint: 'Classic library tracks', colors: ['#E11D48', '#881337'] as const, query: '.mp3', scope: 'all' as SearchScope },
  { id: 'm4a', label: 'AAC & M4A', hint: 'Compact high clarity', colors: ['#059669', '#064E3B'] as const, query: '.m4a', scope: 'all' as SearchScope },
];

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { localTracks, serverTracks, visibility } = useCatalog();
  const { hiddenServerIds, serverUrl: activeUrl } = visibility;
  const recentSearches = useLibraryStore((s) => s.recentSearches);
  const addSearchHistory = useLibraryStore((s) => s.addSearchHistory);
  const clearSearchHistory = useLibraryStore((s) => s.clearSearchHistory);
  const searchServerTracks = useLibraryStore((s) => s.searchServerTracks);

  const drives = useConnectionStore((s) => s.drives);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [query, setQuery] = useState('');
  const [selectedScope, setScope] = useState<SearchScope>('all');
  const scope = !activeUrl && selectedScope === 'server' ? 'all' : selectedScope;
  const listRef = useSongListRef(scope);
  const [selectedDrive, setDriveFilter] = useState<string | null>(null);
  const driveFilter = activeUrl && scope === 'server' ? selectedDrive : null;
  const [remoteState, setRemoteState] = useState<{ key: string; tracks: Track[] }>({
    key: '',
    tracks: [],
  });
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [selectionHeight, setSelectionHeight] = useState(102);
  const listTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const activeSearchKey =
    (query.trim() || driveFilter) && activeUrl && scope !== 'device'
      ? `${activeUrl}|${query.trim()}|${driveFilter ?? ''}`
      : '';

  useEffect(() => {
    if (!activeSearchKey) {
      return;
    }

    let cancelled = false;
    const clean = query.trim();
    const timer = setTimeout(() => {
      setLoadingKey(activeSearchKey);
      const isExtQuery = clean.startsWith('.') && clean.length <= 6;
      void searchServerTracks(isExtQuery ? '' : clean, {
        drive: driveFilter ?? undefined,
        ext: isExtQuery ? clean : undefined,
      })
        .then((tracks) => {
          if (!cancelled) {
            setRemoteState({ key: activeSearchKey, tracks });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteState({ key: activeSearchKey, tracks: [] });
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingKey((prev) => (prev === activeSearchKey ? null : prev));
          }
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeSearchKey, driveFilter, query, searchServerTracks, hiddenServerIds]);

  const searchingServer = Boolean(activeSearchKey) && loadingKey === activeSearchKey;
  const remoteMatches = useMemo(
    () => (activeSearchKey && remoteState.key === activeSearchKey ? remoteState.tracks : []),
    [activeSearchKey, remoteState],
  );

  const localAndCachedResults = useMemo(() => {
    const clean = query.trim().toLowerCase();
    const base = scope === 'device' ? localTracks : scope === 'server' ? serverTracks : [...serverTracks, ...localTracks];

    return base.filter((track) => {
      if (driveFilter && track.driveKey !== driveFilter) return false;
      if (!clean) return true;
      return (
        track.title.toLowerCase().includes(clean) ||
        track.artist.toLowerCase().includes(clean) ||
        track.album.toLowerCase().includes(clean) ||
        track.extension?.toLowerCase().includes(clean) ||
        (track.fileName?.toLowerCase().includes(clean) ?? false)
      );
    });
  }, [driveFilter, localTracks, query, scope, serverTracks]);

  const mergedResults = useMemo(() => {
    const map = new Map<string, Track>();
    if (scope !== 'device') {
      remoteMatches.forEach((t) => {
        if (isTrackVisible(t, visibility)) map.set(t.id, t);
      });
    }
    localAndCachedResults.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    const matches = Array.from(map.values());
    return scope === 'all' && !driveFilter ? preferDeviceTracks(matches) : matches;
  }, [localAndCachedResults, remoteMatches, scope, visibility, driveFilter]);

  const hasQuery = Boolean(query.trim()) || Boolean(driveFilter) || scope !== 'all';
  const playingIndex = usePlayingIndex(mergedResults, currentTrack);
  const selection = useSongSelection(mergedResults);
  const dockBottom =
    Math.max(BottomTabInset, 59 + Math.max(insets.bottom, 8)) +
    (currentTrack ? MiniPlayerHeight + 6 : 0);
  const selectionBottomOffset = dockBottom + 10;
  const bottomPad =
    BottomTabInset +
    (currentTrack ? MiniPlayerHeight + 20 : 18) +
    (selection.active ? selectionHeight + 16 : 0);

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Search</Text>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={Palette.textSecondary} />
          <TextInput
            value={query}
            onChangeText={(value) => {
              if (selection.active) selection.close();
              setQuery(value);
            }}
            onSubmitEditing={() => addSearchHistory(query)}
            placeholder={activeUrl ? 'Songs, artists, albums, .flac, drives...' : 'Songs, artists, albums, .flac...'}
            placeholderTextColor={Palette.textMuted}
            returnKeyType="search"
            autoCorrect={false}
            style={styles.input}
          />
          {searchingServer ? (
            <ActivityIndicator size="small" color={Palette.primary} />
          ) : query.length > 0 || driveFilter ? (
            <Pressable
              onPress={() => {
                selection.close();
                setQuery('');
                setDriveFilter(null);
              }}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={19} color={Palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.scopeRow}>
          {(['all', 'server', 'device'] as const).map((item) => {
            if (!activeUrl && item === 'server') return null;
            const active = scope === item;
            return (
              <Pressable
                key={item}
                onPress={() => {
                  setDriveFilter(null);
                  selection.close();
                  setScope(item);
                }}
                style={[styles.scopeChip, active && styles.scopeChipActive]}
              >
                <Text style={[styles.scopeText, active && styles.scopeTextActive]}>
                  {item === 'all' ? 'All Sources' : item === 'server' ? 'Server Only' : 'Device Only'}
                </Text>
              </Pressable>
            );
          })}
          {driveFilter ? (
            <Pressable onPress={() => setDriveFilter(null)} style={styles.driveChip}>
              <Text style={styles.driveChipText}>Drive {driveFilter.toUpperCase()} ×</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.listStage}>
        <BlurTargetView ref={listTargetRef} style={styles.listStage}>
          <View style={styles.blurTargetCanvas}>
            {!hasQuery ? (
            <ScrollView contentContainerStyle={[styles.browseScroll, { paddingBottom: bottomPad }]}>
              {recentSearches.length > 0 ? (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>Recent Searches</Text>
                    <Pressable onPress={clearSearchHistory}>
                      <Text style={styles.clearLink}>Clear</Text>
                    </Pressable>
                  </View>
                  <View style={styles.recentWrap}>
                    {recentSearches.map((item) => (
                      <Pressable
                        key={item}
                        onPress={() => setQuery(item)}
                        style={({ pressed }) => [styles.recentPill, pressed && styles.pressed]}
                      >
                        <Ionicons name="time-outline" size={13} color={Palette.textSecondary} />
                        <Text style={styles.recentPillText}>{item}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Browse Formats & Sources</Text>
                <View style={styles.grid}>
                  {CATEGORY_CARDS.map((card) => (
                    <Pressable
                      key={card.id}
                      onPress={() => {
                        setScope(card.scope);
                        setQuery(card.query);
                      }}
                      style={({ pressed }) => [styles.catTileWrap, pressed && styles.pressed]}
                    >
                      <LinearGradient
                        colors={card.colors}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.catTile}
                      >
                        <Text style={styles.catTitle}>{card.label}</Text>
                        <Text style={styles.catHint}>{card.hint}</Text>
                      </LinearGradient>
                    </Pressable>
                  ))}
                </View>
              </View>

              {activeUrl && drives.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Server Drives ({drives.length})</Text>
                  <View style={styles.grid}>
                    {drives.map((drive) => (
                      <Pressable
                        key={drive.key}
                        onPress={() => {
                          setScope('server');
                          setDriveFilter(drive.key);
                        }}
                        style={({ pressed }) => [styles.driveCard, pressed && styles.pressed]}
                      >
                        <Ionicons name="hardware-chip-outline" size={18} color={Palette.primary} />
                        <Text style={styles.driveCardLabel}>{drive.label}</Text>
                        <Text numberOfLines={1} style={styles.driveCardPath}>
                          {drive.mount_path}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </ScrollView>
          ) : (
            <FlashList
              ref={listRef}
              maintainVisibleContentPosition={{ disabled: true }}
              data={mergedResults}
              extraData={selection.ids}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{
                paddingBottom: bottomPad,
              }}
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <Ionicons name="search-outline" size={42} color={Palette.textMuted} />
                  <Text style={styles.emptyTitle}>No matching tracks</Text>
                  <Text style={styles.emptyDesc}>
                    Try another keyword or check your server connection in Settings.
                  </Text>
                </View>
              }
              renderItem={({ item, index }) => (
                <TrackRow
                  selection={selection}
                  track={item}
                  playingOffset={playingIndex - index}
                  isPlaying={isPlaying}
                  onPress={() => {
                    if (query.trim()) addSearchHistory(query);
                    void audioEngine.playTrack(item, mergedResults);
                  }}
                  onOptions={() => setSelectedTrack(item)}
                />
              )}
            />
          )}
          </View>
        </BlurTargetView>
        <SelectionBar
          selection={selection}
          blurTarget={listTargetRef}
          bottomOffset={selectionBottomOffset}
          onHeightChange={setSelectionHeight}
        />
      </View>

      <TrackOptionsSheet
        onSelect={selection.start}
        track={selectedTrack}
        visible={Boolean(selectedTrack)}
        onClose={() => setSelectedTrack(null)}
        contextTracks={mergedResults}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  listStage: {
    flex: 1,
  },
  blurTargetCanvas: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 12,
  },
  title: {
    color: Palette.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.glassInput,
    borderRadius: 14,
    paddingHorizontal: 13,
    height: 46,
    gap: 10,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  input: {
    flex: 1,
    color: Palette.text,
    fontSize: 15,
    fontWeight: '500',
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  scopeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Palette.glassCard,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  scopeChipActive: {
    backgroundColor: Palette.text,
    borderColor: Palette.text,
  },
  scopeText: {
    color: Palette.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  scopeTextActive: {
    color: Palette.bg,
  },
  driveChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Palette.primarySoft,
    borderWidth: 1,
    borderColor: Palette.primary,
  },
  driveChipText: {
    color: Palette.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  browseScroll: {
    paddingHorizontal: 16,
    gap: 22,
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: Palette.text,
    fontSize: 17,
    fontWeight: '800',
  },
  clearLink: {
    color: Palette.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  recentWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Palette.glassCard,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  recentPillText: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  catTileWrap: {
    width: '48.5%',
  },
  catTile: {
    borderRadius: 16,
    padding: 15,
    minHeight: 88,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  catTitle: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  catHint: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  driveCard: {
    width: '48.5%',
    backgroundColor: Palette.glassCard,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    gap: 4,
  },
  driveCardLabel: {
    color: Palette.text,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 4,
  },
  driveCardPath: {
    color: Palette.textMuted,
    fontSize: 11,
  },
  emptyWrap: {
    padding: 40,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '700',
  },
  emptyDesc: {
    color: Palette.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
});
