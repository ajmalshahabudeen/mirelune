import { Ionicons } from '@expo/vector-icons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, useScrollToTop } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { MireluneHeader } from '@/components/MireluneHeader';
import { MotionView, useHighlightTransition } from '@/components/Motion';
import { PermissionBanner } from '@/components/PermissionBanner';
import { PlaybackTitle, usePlayingIndex } from '@/components/playback-highlight';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { BottomTabInset, MiniPlayerHeight, Palette } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { mergeUnifiedTracks } from '@/services/combined-tracks';
import { useConnectionStore } from '@/store/useConnectionStore';
import {
  resolveLikedTracks,
  useLibraryStore,
} from '@/store/useLibraryStore';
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
  const listRef = useRef<FlashListRef<Track>>(null);
  const homeTabRef = useRef({
    scrollToTop: () => listRef.current?.scrollToTop({ animated: true }),
  });
  useScrollToTop(homeTabRef);

  const serverTracks = useLibraryStore((s) => s.serverTracks);
  const hiddenServerIds = useLibraryStore((s) => s.hiddenServerIds);
  const localTracks = useLibraryStore((s) => s.localTracks);
  const favoriteIds = useLibraryStore((s) => s.favoriteIds);
  const favoriteTracks = useLibraryStore((s) => s.favoriteTracks);
  const recentTrackIds = useLibraryStore((s) => s.recentTrackIds);
  const serverLoading = useLibraryStore((s) => s.serverLoading);
  const localScanning = useLibraryStore((s) => s.localScanning);
  const checkLocalPermissionAndScan = useLibraryStore((s) => s.checkLocalPermissionAndScan);
  const syncServerTracks = useLibraryStore((s) => s.syncServerTracks);

  const connectionStatus = useConnectionStore((s) => s.status);
  const activeUrl = useConnectionStore((s) => s.activeUrl);
  const connectAndScan = useConnectionStore((s) => s.connectAndScan);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [filter, setFilter] = useState<SourceFilter>('all');
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const allTracks = useMemo(
    () => mergeUnifiedTracks(localTracks, serverTracks),
    [localTracks, serverTracks],
  );

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    allTracks.forEach((t) => map.set(t.id, t));
    return map;
  }, [allTracks]);

  const likedTracks = useMemo(
    () => resolveLikedTracks(favoriteIds, favoriteTracks, allTracks, activeUrl, hiddenServerIds),
    [activeUrl, allTracks, favoriteIds, favoriteTracks, hiddenServerIds],
  );

  const filteredTracks = useMemo(() => {
    if (filter === 'device') return localTracks;
    if (filter === 'server') return serverTracks;
    if (filter === 'favorites') return likedTracks;
    return allTracks;
  }, [allTracks, filter, likedTracks, localTracks, serverTracks]);

  const playingIndex = usePlayingIndex(filteredTracks, currentTrack);
  const highlightTransition = useHighlightTransition();

  const recentTracks = useMemo(
    () =>
      recentTrackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t))
        .slice(0, 10),
    [recentTrackIds, trackMap],
  );

  const quickPicks = useMemo(() => {
    return filteredTracks.slice(0, 6);
  }, [filteredTracks]);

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

  const listBottomPadding = BottomTabInset + (currentTrack ? MiniPlayerHeight + 22 : 18);

  const headerElement = (
    <View style={styles.listHeader}>
      <PermissionBanner />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}
      >
        {FILTER_CHIPS.map((chip) => {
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

          <View style={styles.quickGrid}>
            {quickPicks.map((item, idx) => {
              const active = currentTrack?.id === item.id;
              return (
                <MotionView
                  key={item.id}
                  from={{ opacity: 0, translateY: 8 }}
                  animate={{ opacity: 1, translateY: 0 }}
                  transition={{ type: 'timing', duration: 240, delay: idx * 35 }}
                  style={styles.quickTileWrap}
                >
                  <Pressable
                    onPress={() => void audioEngine.playTrack(item, filteredTracks)}
                    onLongPress={() => setSelectedTrack(item)}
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
                    <ArtworkTile
                      seed={`${item.id}-${item.album}`}
                      artworkUrl={item.artworkUrl}
                      size={48}
                      borderRadius={8}
                      source={item.source}
                      isActive={active}
                      isPlaying={active && isPlaying}
                    />
                    <View style={styles.quickMeta}>
                      <PlaybackTitle active={active} style={styles.quickTitle}>
                        {item.title}
                      </PlaybackTitle>
                      <Text numberOfLines={1} style={styles.quickArtist}>
                        {item.artist}
                      </Text>
                    </View>
                  </Pressable>
                </MotionView>
              );
            })}
          </View>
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
          {filter === 'all' ? allTracks.length - localTracks.length : serverTracks.length} online · {localTracks.length} local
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

      <FlashList
        ref={listRef}
        data={filteredTracks}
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
            track={item}
            playingOffset={playingIndex - index}
            isPlaying={isPlaying}
            onPress={() => void audioEngine.playTrack(item, filteredTracks)}
            onOptions={() => setSelectedTrack(item)}
          />
        )}
      />

      <TrackOptionsSheet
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
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 8,
  },
  quickTileWrap: {
    width: '48.7%',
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
  quickMeta: {
    flex: 1,
    gap: 2,
  },
  quickTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  quickArtist: {
    color: Palette.textSecondary,
    fontSize: 11,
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
