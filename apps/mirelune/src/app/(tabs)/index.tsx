import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, useScrollToTop } from 'expo-router';
import React, { type ComponentRef, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { MireluneHeader } from '@/components/MireluneHeader';
import { quickPickEntrance, useHighlightTransition } from '@/components/Motion';
import { PermissionBanner } from '@/components/PermissionBanner';
import { UpdateBanner } from '@/components/UpdateBanner';
import { PlaybackTitle, usePlayingIndex } from '@/components/playback-highlight';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { BottomTabInset, MaxContentWidth, MiniPlayerHeight, Palette } from '@/constants/theme';
import { useSongListRef } from '@/hooks/use-song-list-ref';
import { buildStreamUrl } from '@/services/api';
import { audioEngine } from '@/services/audioEngine';
import { preferDeviceTracks } from '@/services/combined-tracks';
import { isTrackVisible } from '@/services/device-library';
import { triggerHaptic } from '@/services/haptics';
import {
  type QuickPickCard,
  buildQuickPicks,
  chunkQuickPickColumns,
} from '@/services/quick-picks';
import { usePlaylistStore } from '@/store/playlist-store';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useCatalog, useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { SourceFilter, Track } from '@/types/music';

const FILTER_CHIPS: { key: SourceFilter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'all', label: 'All Music', icon: 'musical-notes-outline' },
  { key: 'device', label: 'On Device', icon: 'phone-portrait-outline' },
  { key: 'server', label: 'Server', icon: 'cloud-outline' },
  { key: 'favorites', label: 'Liked', icon: 'heart-outline' },
];

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { serverTracks, localTracks, allTracks, likedTracks, visibility } = useCatalog();
  const { serverUrl, offlineCopies } = visibility;
  const visiblePlaylists = useVisiblePlaylists();
  const savedPlaylistTracks = usePlaylistStore((s) => s.tracks);

  const [selectedFilter, setFilter] = useState<SourceFilter>('all');
  const filter = !serverUrl && selectedFilter === 'server' ? 'all' : selectedFilter;
  const listRef = useSongListRef(filter);
  const homeTabRef = useRef({
    scrollToTop: () => listRef.current?.scrollToTop({ animated: true }),
  });
  useScrollToTop(homeTabRef);

  const recentTrackIds = useLibraryStore((s) => s.recentTrackIds);
  const serverLoading = useLibraryStore((s) => s.serverLoading);
  const localScanning = useLibraryStore((s) => s.localScanning);
  const checkLocalPermissionAndScan = useLibraryStore((s) => s.checkLocalPermissionAndScan);
  const syncServerTracks = useLibraryStore((s) => s.syncServerTracks);

  const connectionStatus = useConnectionStore((s) => s.status);
  const connectAndScan = useConnectionStore((s) => s.connectAndScan);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectionHeight, setSelectionHeight] = useState(102);
  const listTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    allTracks.forEach((t) => map.set(t.id, t));
    return map;
  }, [allTracks]);

  const filteredTracks = useMemo(() => {
    if (filter === 'device') return localTracks;
    if (filter === 'server') return serverTracks;
    if (filter === 'favorites') return likedTracks;
    return allTracks;
  }, [allTracks, filter, likedTracks, localTracks, serverTracks]);

  const playingIndex = usePlayingIndex(filteredTracks, currentTrack);
  const selection = useSongSelection(filteredTracks);
  const highlightTransition = useHighlightTransition();

  const recentTracks = useMemo(
    () =>
      [...new Set(recentTrackIds.map((id) => offlineCopies.get(id)?.id ?? id))]
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t))
        .slice(0, 10),
    [recentTrackIds, trackMap, offlineCopies],
  );

  const playlistEntries = useMemo(
    () =>
      visiblePlaylists.map((playlist) => {
        const resolved = playlist.trackIds
          .map((id) => {
            const offline = offlineCopies.get(id);
            if (offline) return offline;
            const live = trackMap.get(id);
            if (live) return live;
            const saved = savedPlaylistTracks[id];
            if (
              saved?.source === 'server' &&
              serverUrl &&
              saved.serverTrackId &&
              isTrackVisible(saved, visibility)
            ) {
              return { ...saved, uri: buildStreamUrl(serverUrl, saved.serverTrackId) };
            }
            return undefined;
          })
          .filter((t): t is Track => Boolean(t && t.uri && (t.source === 'device' || serverUrl)));
        return { playlist, tracks: preferDeviceTracks(resolved) };
      }),
    [visiblePlaylists, offlineCopies, trackMap, savedPlaylistTracks, serverUrl, visibility],
  );

  const quickPicks = useMemo(
    () =>
      buildQuickPicks({
        filter,
        filteredTracks,
        likedTracks,
        recentTracks,
        playlists: playlistEntries,
      }),
    [filter, filteredTracks, likedTracks, recentTracks, playlistEntries],
  );

  const quickColumns = useMemo(() => chunkQuickPickColumns(quickPicks), [quickPicks]);

  const effectiveWidth = Math.min(windowWidth, MaxContentWidth);
  const quickColumnWidth =
    effectiveWidth > 540
      ? 212
      : quickColumns.length <= 2
        ? Math.max(150, Math.floor((effectiveWidth - 40) / 2))
        : Math.max(152, Math.floor((effectiveWidth - 52) / 2));

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([
        checkLocalPermissionAndScan({ force: true }),
        connectAndScan().then((url) => (url ? syncServerTracks() : undefined)),
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  const dockBottom =
    Math.max(BottomTabInset, 59 + Math.max(insets.bottom, 8)) +
    (currentTrack ? MiniPlayerHeight + 6 : 0);
  const selectionBottomOffset = dockBottom + 10;
  const listBottomPadding =
    BottomTabInset +
    (currentTrack ? MiniPlayerHeight + 22 : 18) +
    (selection.active ? selectionHeight + 16 : 0);

  function renderQuickPickCard(item: QuickPickCard, idx: number) {
    const active = item.kind === 'track' && currentTrack?.id === item.track.id;

    const handlePress = () => {
      if (item.kind === 'track') {
        void audioEngine.playTrack(item.track, filteredTracks);
        return;
      }
      triggerHaptic('light');
      void audioEngine.playQueue(item.tracks, 0);
    };

    const handleLongPress = () => {
      if (item.kind === 'track') {
        setSelectedTrack(item.track);
        return;
      }
      triggerHaptic('light');
      void audioEngine.playShuffled(item.tracks);
    };

    const subtitleIcon: keyof typeof Ionicons.glyphMap | null =
      item.kind === 'liked'
        ? 'heart'
        : item.kind === 'recent'
          ? 'time-outline'
          : item.kind === 'playlist'
            ? 'albums-outline'
            : null;

    return (
      <Animated.View key={item.id} entering={quickPickEntrance(idx)}>
        <Pressable
          onPress={handlePress}
          onLongPress={handleLongPress}
          style={({ pressed }) => [styles.quickTile, pressed && styles.pressed]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.quickTileBackground,
              active && styles.quickTileActive,
              highlightTransition,
              { transitionProperty: ['backgroundColor', 'borderColor'] },
            ]}
          />

          {item.kind === 'liked' ? (
            <LinearGradient
              colors={['#F94E26', '#E11D48', '#1C0914']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.quickBadgeTile}
            >
              <Ionicons name="heart" size={22} color="#FFFFFF" />
            </LinearGradient>
          ) : item.kind === 'recent' ? (
            <LinearGradient
              colors={['#38BDF8', '#2563EB', '#091126']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.quickBadgeTile}
            >
              <Ionicons name="time" size={22} color="#FFFFFF" />
            </LinearGradient>
          ) : item.kind === 'playlist' ? (
            <ArtworkTile
              seed={item.playlist.id}
              artworkUrl={item.tracks[0]?.artworkUrl}
              size={48}
              borderRadius={8}
            />
          ) : (
            <ArtworkTile
              seed={`${item.track.id}-${item.track.album}`}
              artworkUrl={item.track.artworkUrl}
              size={48}
              borderRadius={8}
              source={item.track.source}
              isActive={active}
              isPlaying={active && isPlaying}
            />
          )}

          <View style={styles.quickMeta}>
            <PlaybackTitle active={active} style={styles.quickTitle}>
              {item.title}
            </PlaybackTitle>
            <View style={styles.quickSubRow}>
              {subtitleIcon ? (
                <Ionicons
                  name={subtitleIcon}
                  size={10.5}
                  color={item.kind === 'liked' ? Palette.primary : Palette.textSecondary}
                />
              ) : null}
              <Text numberOfLines={1} style={styles.quickArtist}>
                {item.subtitle}
              </Text>
            </View>
          </View>
        </Pressable>
      </Animated.View>
    );
  }

  const headerElement = (
    <View style={styles.listHeader}>
      <PermissionBanner />
      <UpdateBanner />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}
      >
        {FILTER_CHIPS.map((chip) => {
          if (!serverUrl && chip.key === 'server') return null;
          const active = filter === chip.key;
          return (
            <Pressable
              key={chip.key}
              onPress={() => setFilter(chip.key)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={chip.icon}
                size={14}
                color={active ? Palette.bg : Palette.textSecondary}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{chip.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {quickPicks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.kicker}>SPEED DIAL</Text>
              <Text style={styles.sectionTitle}>Quick Picks</Text>
            </View>
            <View style={styles.quickBtns}>
              <Pressable
                onPress={() => void audioEngine.playInOrder(filteredTracks)}
                style={({ pressed }) => [styles.playAllBtn, pressed && styles.pressed]}
              >
                <Ionicons name="play" size={14} color="#FFFFFF" />
                <Text style={styles.playAllText}>Play All</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Shuffle songs"
                onPress={() => void audioEngine.playShuffled(filteredTracks)}
                style={({ pressed }) => [styles.shuffleBtn, pressed && styles.pressed]}
              >
                <Ionicons name="shuffle" size={16} color={Palette.text} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            horizontal
            nestedScrollEnabled
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickScroll}
          >
            {quickColumns.map((column, colIdx) => (
              <View key={`qp-col-${colIdx}`} style={[styles.quickColumn, { width: quickColumnWidth }]}>
                {column.map((item, rowIdx) =>
                  renderQuickPickCard(item, colIdx * 3 + rowIdx),
                )}
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {recentTracks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.kicker}>JUMP BACK IN</Text>
              <Text style={styles.sectionTitle}>Recently Played</Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.recentScroll}
          >
            {recentTracks.map((item) => {
              const active = currentTrack?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => void audioEngine.playTrack(item, recentTracks)}
                  onLongPress={() => setSelectedTrack(item)}
                  style={({ pressed }) => [styles.recentCard, pressed && styles.pressed]}
                >
                  <ArtworkTile
                    seed={`${item.id}-${item.album}`}
                    artworkUrl={item.artworkUrl}
                    size={122}
                    borderRadius={14}
                    source={item.source}
                    isActive={active}
                    isPlaying={active && isPlaying}
                  />
                  <PlaybackTitle active={active} style={styles.recentTitle}>
                    {item.title}
                  </PlaybackTitle>
                  <Text numberOfLines={1} style={styles.recentArtist}>
                    {item.artist}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.feedHeader}>
        <View>
          <Text style={styles.kicker}>UNIFIED CATALOG</Text>
          <Text style={styles.sectionTitle}>
            {filter === 'all'
              ? `Songs (${filteredTracks.length})`
              : filter === 'device'
                ? `On Device (${filteredTracks.length})`
                : filter === 'server'
                  ? `Server Library (${filteredTracks.length})`
                  : `Liked Songs (${filteredTracks.length})`}
          </Text>
        </View>
        <Text style={styles.statsPill}>
          {serverUrl ? `${filter === 'all' ? allTracks.length - localTracks.length : serverTracks.length} online · ` : ''}
          {localTracks.length} local
        </Text>
      </View>
    </View>
  );

  const emptyElement = (
    <View style={styles.emptyCard}>
      <Ionicons name="musical-notes-outline" size={44} color={Palette.textMuted} />
      <Text style={styles.emptyTitle}>
        {connectionStatus === 'scanning' || serverLoading || localScanning
          ? 'Discovering your music...'
          : 'No tracks loaded yet'}
      </Text>
      <Text style={styles.emptyDesc}>
        Mirelune automatically scans your local Wi-Fi on port 38468 and your device audio folders.
        You can also configure a public server URL in Settings.
      </Text>
      <View style={styles.emptyActions}>
        <Pressable
          onPress={() => void handleRefresh()}
          style={({ pressed }) => [styles.playAllBtn, pressed && styles.pressed]}
        >
          <Ionicons name="refresh" size={14} color="#FFFFFF" />
          <Text style={styles.playAllText}>Scan Again</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/settings')}
          style={({ pressed }) => [styles.secondaryEmptyBtn, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryEmptyText}>Server Settings</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['rgba(249, 78, 38, 0.2)', 'rgba(225, 29, 72, 0.06)', Palette.bg]}
        locations={[0, 0.25, 0.55]}
        style={styles.topGlow}
        pointerEvents="none"
      />

      <SafeAreaView edges={['top']} style={styles.safeTop}>
        <MireluneHeader subtitle={`${allTracks.length} ${allTracks.length === 1 ? 'song' : 'songs'}`} />
      </SafeAreaView>

      <View style={styles.listStage}>
        <BlurTargetView ref={listTargetRef} style={styles.listStage}>
          <View style={styles.blurTargetCanvas}>
            <LinearGradient
              colors={['rgba(249, 78, 38, 0.11)', 'rgba(225, 29, 72, 0.03)', Palette.bg]}
              locations={[0, 0.35, 0.75]}
              style={styles.listTopGlow}
              pointerEvents="none"
            />
            <FlashList
              ref={listRef}
              maintainVisibleContentPosition={{ disabled: true }}
              data={filteredTracks}
              extraData={selection.ids}
              keyExtractor={(item) => item.id}
              ListHeaderComponent={headerElement}
              ListEmptyComponent={emptyElement}
              contentContainerStyle={{ paddingBottom: listBottomPadding }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void handleRefresh()}
                  tintColor={Palette.primary}
                  colors={[Palette.primary]}
                />
              }
              renderItem={({ item, index }) => (
                <TrackRow
                  selection={selection}
                  track={item}
                  playingOffset={playingIndex - index}
                  isPlaying={isPlaying}
                  onPress={() => void audioEngine.playTrack(item, filteredTracks)}
                  onOptions={() => setSelectedTrack(item)}
                />
              )}
            />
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
        contextTracks={filteredTracks}
      />
    </View>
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
  listTopGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 210,
  },
  topGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 300,
  },
  safeTop: {
    backgroundColor: 'transparent',
  },
  listHeader: {
    paddingTop: 2,
  },
  chipsScroll: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  chipActive: {
    backgroundColor: Palette.text,
    borderColor: Palette.text,
  },
  chipText: {
    color: Palette.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  chipTextActive: {
    color: Palette.bg,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  kicker: {
    color: Palette.primary,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  sectionTitle: {
    color: Palette.text,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginTop: 2,
  },
  quickBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  playAllText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  shuffleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  quickColumn: {
    gap: 8,
  },
  quickTileBackground: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Palette.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  quickTile: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 7,
    gap: 9,
  },
  quickTileActive: {
    borderColor: 'rgba(249, 78, 38, 0.55)',
    backgroundColor: 'rgba(249, 78, 38, 0.1)',
  },
  quickBadgeTile: {
    width: 48,
    height: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  quickMeta: {
    flex: 1,
    gap: 2,
  },
  quickTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  quickSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  quickArtist: {
    color: Palette.textSecondary,
    fontSize: 11,
    flexShrink: 1,
  },
  recentScroll: {
    paddingHorizontal: 16,
    gap: 12,
  },
  recentCard: {
    width: 122,
    gap: 6,
  },
  recentTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  recentArtist: {
    color: Palette.textSecondary,
    fontSize: 11.5,
  },
  feedHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  statsPill: {
    color: Palette.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  emptyCard: {
    margin: 16,
    padding: 24,
    borderRadius: 20,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 16.5,
    fontWeight: '800',
  },
  emptyDesc: {
    color: Palette.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  emptyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  secondaryEmptyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
  },
  secondaryEmptyText: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
