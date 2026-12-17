import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { BlurTargetView } from 'expo-blur';
import { useRouter } from 'expo-router';
import React, { type ComponentRef, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { MireluneHeader } from '@/components/MireluneHeader';
import { PermissionBanner } from '@/components/PermissionBanner';
import { PlaylistForm, PlaylistStatus } from '@/components/playlist-form';
import { PlaybackHighlight, PlaybackTitle, usePlayingIndex } from '@/components/playback-highlight';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { BottomTabInset, MiniPlayerHeight, Palette, formatBytes } from '@/constants/theme';
import { useSongListRef } from '@/hooks/use-song-list-ref';
import { buildStreamUrl } from '@/services/api';
import { audioEngine } from '@/services/audioEngine';
import { usePlaylistStore } from '@/store/playlist-store';
import { useAuthStore } from '@/store/useAuthStore';
import { useConnectionStore } from '@/store/useConnectionStore';
import { preferDeviceTracks } from '@/services/combined-tracks';
import { useCatalog, useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { LibraryTab, SortField, SourceFilter, Track } from '@/types/music';

const LIBRARY_TABS: { key: LibraryTab; label: string }[] = [
  { key: 'tracks', label: 'Songs' },
  { key: 'playlists', label: 'Playlists' },
  { key: 'albums', label: 'Albums' },
  { key: 'artists', label: 'Artists' },
  { key: 'drives', label: 'Drives' },
];

const SORT_OPTIONS: { key: SortField; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'album', label: 'Album' },
  { key: 'duration', label: 'Duration' },
  { key: 'recent', label: 'Recent' },
];

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const { serverTracks, localTracks, allTracks, likedTracks, visibility } = useCatalog();
  const { serverUrl: activeUrl, offlineCopies } = visibility;
  const visiblePlaylists = useVisiblePlaylists();
  const {
    tracks: savedTracks,
    status,
    saving,
    removeTrackFromPlaylist,
    deletePlaylist,
  } = usePlaylistStore();
  const localScanning = useLibraryStore((s) => s.localScanning);
  const serverLoading = useLibraryStore((s) => s.serverLoading);
  const checkLocalPermissionAndScan = useLibraryStore((s) => s.checkLocalPermissionAndScan);
  const syncServerTracks = useLibraryStore((s) => s.syncServerTracks);

  const router = useRouter();
  const authUser = useAuthStore((s) => s.user);
  const drives = useConnectionStore((s) => s.drives);
  const recentScans = useConnectionStore((s) => s.recentScans);
  const remoteScanSubmitting = useConnectionStore((s) => s.remoteScanSubmitting);
  const dispatchRemoteDriveScan = useConnectionStore((s) => s.dispatchRemoteDriveScan);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [selectedTab, setTab] = useState<LibraryTab>('tracks');
  const tab = !activeUrl && selectedTab === 'drives' ? 'tracks' : selectedTab;
  const [selectedFilter, setSourceFilter] = useState<SourceFilter>('all');
  const sourceFilter = !activeUrl && selectedFilter === 'server' ? 'all' : selectedFilter;
  const listRef = useSongListRef(sourceFilter);
  const [sortBy, setSortBy] = useState<SortField>('title');
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null);
  const [selectionHeight, setSelectionHeight] = useState(102);
  const listTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const trackById = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of Object.values(savedTracks)) {
      if (t.source === 'server' && activeUrl && t.serverTrackId) {
        map.set(t.id, { ...t, uri: buildStreamUrl(activeUrl, t.serverTrackId) });
      }
    }
    likedTracks.forEach((t) => map.set(t.id, t));
    serverTracks.forEach((t) => map.set(t.id, t));
    localTracks.forEach((t) => map.set(t.id, t));
    return map;
  }, [activeUrl, serverTracks, localTracks, likedTracks, savedTracks]);

  const playlists = useMemo(() => visiblePlaylists.map((playlist) => {
    const known = playlist.trackIds.flatMap((id) => trackById.get(id) ?? savedTracks[id] ?? []);
    const keep = new Set(preferDeviceTracks(known).map((track) => track.id));
    const trackIds = playlist.trackIds.filter(
      (id) => keep.has(id) || (!trackById.has(id) && !savedTracks[id]),
    );
    return { ...playlist, trackIds };
  }), [visiblePlaylists, trackById, savedTracks]);

  function availableTrack(id: string) {
    const track = trackById.get(id);
    return track?.uri && (track.source === 'device' || activeUrl) ? track : undefined;
  }

  function playlistTracks(ids: string[]) {
    return ids.map(availableTrack).filter((t): t is Track => !!t);
  }

  const expandedPlaylist = playlists.find((pl) => pl.id === expandedPlaylistId);
  const playlistPlayingIndex = currentTrack && expandedPlaylist
    ? expandedPlaylist.trackIds.indexOf(currentTrack.id)
    : -1;

  const sortedTracks = useMemo(() => {
    const filtered = sourceFilter === 'favorites' ? likedTracks
      : sourceFilter === 'device' ? localTracks
      : sourceFilter === 'server' ? serverTracks
      : allTracks;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'artist') return a.artist.localeCompare(b.artist);
      if (sortBy === 'album') return a.album.localeCompare(b.album);
      if (sortBy === 'duration') return (b.durationSeconds ?? 0) - (a.durationSeconds ?? 0);
      if (sortBy === 'recent') {
        const aTime = a.creationTime ?? (a.updatedAt ? Date.parse(a.updatedAt) : 0);
        const bTime = b.creationTime ?? (b.updatedAt ? Date.parse(b.updatedAt) : 0);
        return bTime - aTime;
      }
      return a.title.localeCompare(b.title);
    });
  }, [allTracks, likedTracks, localTracks, serverTracks, sortBy, sourceFilter]);

  const albums = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; tracks: Track[] }>();
    allTracks.forEach((track) => {
      const albumName = track.album || 'Single';
      const existing = map.get(albumName);
      if (existing) {
        existing.tracks.push(track);
      } else {
        map.set(albumName, { name: albumName, artist: track.artist, tracks: [track] });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.tracks.length - a.tracks.length);
  }, [allTracks]);

  const artists = useMemo(() => {
    const map = new Map<string, { name: string; tracks: Track[] }>();
    allTracks.forEach((track) => {
      const artistName = track.artist || 'Unknown Artist';
      const existing = map.get(artistName);
      if (existing) {
        existing.tracks.push(track);
      } else {
        map.set(artistName, { name: artistName, tracks: [track] });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.tracks.length - a.tracks.length);
  }, [allTracks]);

  const playingIndex = usePlayingIndex(sortedTracks, currentTrack);
  const selection = useSongSelection(tab === 'playlists' && expandedPlaylist
    ? playlistTracks(expandedPlaylist.trackIds) : sortedTracks);
  const dockBottom =
    Math.max(BottomTabInset, 59 + Math.max(insets.bottom, 8)) +
    (currentTrack ? MiniPlayerHeight + 6 : 0);
  const selectionBottomOffset = dockBottom + 10;
  const bottomPad =
    BottomTabInset +
    (currentTrack ? MiniPlayerHeight + 22 : 18) +
    (selection.active ? selectionHeight + 16 : 0);

  const cycleSort = () => {
    const idx = SORT_OPTIONS.findIndex((o) => o.key === sortBy);
    setSortBy(SORT_OPTIONS[(idx + 1) % SORT_OPTIONS.length]?.key ?? 'title');
  };

  const uploadButton = (
    <Pressable onPress={() => router.push('/upload')} style={styles.utilityBtn}>
      <Ionicons name="cloud-upload-outline" size={14} color={Palette.primary} />
      <Text style={styles.utilityBtnText}>Upload songs</Text>
    </Pressable>
  );

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <MireluneHeader subtitle={activeUrl ? 'Songs, playlists & server drives' : 'Songs & playlists'} />
      <PermissionBanner />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabStripScroll}
        contentContainerStyle={styles.tabStrip}
      >
        {LIBRARY_TABS.map((item) => {
          if (!activeUrl && item.key === 'drives') return null;
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => { selection.close(); setTab(item.key); }}
              style={[styles.subTab, active && styles.subTabActive]}
            >
              <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.listStage}>
        <BlurTargetView ref={listTargetRef} style={styles.listStage}>
          <View style={styles.blurTargetCanvas}>
            {tab === 'tracks' ? (
              <FlashList
                ref={listRef}
                maintainVisibleContentPosition={{ disabled: true }}
                data={sortedTracks}
                extraData={selection.ids}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{
                  paddingBottom: bottomPad,
                }}
          ListHeaderComponent={
            <View style={styles.trackControls}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsRow}
              >
                {(['all', 'device', 'server', 'favorites'] as const).map((key) => {
                  if (!activeUrl && key === 'server') return null;
                  const active = sourceFilter === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => { selection.close(); setSourceFilter(key); }}
                      style={[styles.filterPill, active && styles.filterPillActive]}
                    >
                      <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                        {key === 'all'
                          ? `All (${allTracks.length})`
                          : key === 'device'
                            ? `Device (${localTracks.length})`
                            : key === 'server'
                              ? `Server (${serverTracks.length})`
                              : `Liked (${likedTracks.length})`}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.utilityRow}>
                <Pressable onPress={cycleSort} style={styles.utilityBtn}>
                  <Ionicons name="swap-vertical" size={14} color={Palette.textSecondary} />
                  <Text style={styles.utilityBtnText}>
                    Sort: {SORT_OPTIONS.find((s) => s.key === sortBy)?.label}
                  </Text>
                </Pressable>

                {sortedTracks.length > 0 ? (
                  <Pressable
                    accessibilityLabel="Shuffle songs"
                    onPress={() => void audioEngine.playShuffled(sortedTracks)}
                    style={styles.utilityBtn}
                  >
                    <Ionicons name="shuffle" size={17} color={Palette.primary} />
                    <Text style={styles.utilityBtnText}>Shuffle</Text>
                  </Pressable>
                ) : null}
                <View style={styles.rescanGroup}>
                  <Pressable
                    onPress={() => void checkLocalPermissionAndScan({ force: true })}
                    style={styles.utilityBtn}
                  >
                    {localScanning ? (
                      <ActivityIndicator size="small" color={Palette.sky} />
                    ) : (
                      <Ionicons name="phone-portrait-outline" size={14} color={Palette.sky} />
                    )}
                    <Text style={styles.utilityBtnText}>Scan Device</Text>
                  </Pressable>

                  {activeUrl ? (
                    <Pressable onPress={() => void syncServerTracks()} style={styles.utilityBtn}>
                      {serverLoading ? (
                        <ActivityIndicator size="small" color={Palette.emerald} />
                      ) : (
                        <Ionicons name="cloud-download-outline" size={14} color={Palette.emerald} />
                      )}
                      <Text style={styles.utilityBtnText}>Sync</Text>
                    </Pressable>
                  ) : null}

                  {activeUrl ? uploadButton : null}
                </View>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No songs in this view</Text>
              <Text style={styles.emptySub}>
                Switch filters above or scan your device.
              </Text>
            </View>
          }
          renderItem={({ item, index }) => (
            <TrackRow
              selection={selection}
              track={item}
              playingOffset={playingIndex - index}
              isPlaying={isPlaying}
              onPress={() => void audioEngine.playTrack(item, sortedTracks)}
              onOptions={() => setSelectedTrack(item)}
            />
          )}
        />
      ) : null}

      {tab === 'playlists' ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingBottom: bottomPad,
            },
          ]}
        >
          <View style={styles.createPlaylistCard}>
            <Text style={styles.cardHeading}>Your playlists</Text>
            <Text style={styles.cardSub}>
              {authUser
                ? 'Saved on this device and synced with your Mirelune account.'
                : 'Saved on this device. Sign in under Settings to sync across devices.'}
            </Text>
            <PlaylistStatus />
            {status === 'ready' ? <PlaylistForm /> : null}
          </View>

          {status === 'ready' && playlists.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="albums-outline" size={40} color={Palette.textMuted} />
              <Text style={styles.emptyTitle}>No playlists yet</Text>
            </View>
          ) : null}
          {status === 'ready' &&
            playlists.map((pl) => {
              const tracks = playlistTracks(pl.trackIds);
              const unavailable = pl.trackIds.length - tracks.length;
              const expanded = expandedPlaylistId === pl.id;

              return (
                <View key={pl.id} style={styles.groupCard}>
                  <View style={styles.groupHeader}>
                    <Pressable
                      accessibilityRole="button"
                      aria-expanded={expanded}
                      onPress={() => {
                        setRenaming(false);
                        setConfirmDelete(false);
                        selection.close();
                        setExpandedPlaylistId(expanded ? null : pl.id);
                      }}
                      style={[styles.groupHeader, { flex: 1 }]}
                    >
                      <ArtworkTile seed={pl.id} size={44} borderRadius={10} />
                      <View style={styles.groupMeta}>
                        <Text numberOfLines={2} style={styles.groupTitle}>
                          {pl.name}
                        </Text>
                        <Text style={styles.groupSub}>
                          {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                          {unavailable ? ` · ${unavailable} unavailable` : ''}
                        </Text>
                      </View>
                      <Ionicons
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={Palette.textSecondary}
                      />
                    </Pressable>
                    {tracks.length > 0 ? (
                      <>
                        <Pressable
                          accessibilityLabel={`Shuffle ${pl.name}`}
                          onPress={() => void audioEngine.playShuffled(tracks)}
                          style={styles.iconPad}
                        >
                          <Ionicons name="shuffle" size={21} color={Palette.text} />
                        </Pressable>
                        <Pressable
                          accessibilityLabel={`Play ${pl.name} in order`}
                          onPress={() => void audioEngine.playInOrder(tracks)}
                          style={styles.playMiniBtn}
                        >
                          <Ionicons name="play" size={16} color="#FFFFFF" />
                        </Pressable>
                      </>
                    ) : null}
                  </View>

                  {expanded ? (
                    <View style={styles.playlistTracksWrap}>
                      {renaming ? (
                        <PlaylistForm playlist={pl} onClose={() => setRenaming(false)} />
                      ) : (
                        <View style={styles.groupHeader}>
                          {confirmDelete ? (
                            <Text style={[styles.groupSub, { flex: 1 }]}>
                              Delete this playlist?
                            </Text>
                          ) : null}
                          <Pressable
                            disabled={saving}
                            style={styles.utilityBtn}
                            onPress={() =>
                              confirmDelete ? setConfirmDelete(false) : setRenaming(true)
                            }
                          >
                            <Ionicons
                              name={confirmDelete ? 'close' : 'pencil-outline'}
                              size={16}
                              color={Palette.text}
                            />
                            <Text style={styles.utilityBtnText}>
                              {confirmDelete ? 'Cancel' : 'Rename'}
                            </Text>
                          </Pressable>
                          <Pressable
                            disabled={saving}
                            style={styles.utilityBtn}
                            onPress={() => {
                              if (confirmDelete) void deletePlaylist(pl.id);
                              else setConfirmDelete(true);
                            }}
                          >
                            <Ionicons name="trash-outline" size={16} color={Palette.danger} />
                            <Text style={[styles.utilityBtnText, { color: Palette.danger }]}>
                              Delete
                            </Text>
                          </Pressable>
                        </View>
                      )}
                      {pl.trackIds.map((id, index) => {
                        const playable = availableTrack(id);
                        const track = playable ?? savedTracks[id] ?? trackById.get(id);
                        return (
                          <View key={id} style={styles.playlistTrackRow}>
                            <PlaybackHighlight offset={playlistPlayingIndex - index} />
                            <Pressable
                              disabled={selection.active && !playable}
                              accessibilityRole={selection.active ? 'checkbox' : 'button'}
                              accessibilityState={selection.active ? { checked: selection.ids.has(id) } : undefined}
                              onPress={() => {
                                if (!playable) return;
                                if (selection.active) selection.toggle(playable);
                                else void audioEngine.playTrack(playable, tracks);
                              }}
                              onLongPress={() => {
                                if (selection.active && playable) selection.toggle(playable);
                                else if (track) setSelectedTrack(track);
                              }}
                              style={styles.playlistTrackMain}
                            >
                              <PlaybackTitle
                                style={styles.playlistTrackTitle}
                                active={playlistPlayingIndex === index}
                              >
                                {track?.title ?? 'Unavailable song'}
                              </PlaybackTitle>
                              <Text numberOfLines={1} style={styles.playlistTrackArtist}>
                                {playable ? playable.artist : 'Unavailable'}
                              </Text>
                            </Pressable>
                            {selection.active ? (
                              <Pressable disabled={!playable} onPress={() => playable && selection.toggle(playable)}
                                style={styles.iconPad} accessibilityLabel="Toggle selection">
                                <Ionicons name={selection.ids.has(id) ? 'checkmark-circle' : 'ellipse-outline'}
                                  size={22} color={selection.ids.has(id) ? Palette.primary : Palette.textMuted} />
                              </Pressable>
                            ) : <Pressable
                              accessibilityLabel={`Remove ${track?.title ?? 'song'} from playlist`}
                              disabled={saving}
                              onPress={() => void removeTrackFromPlaylist(pl.id, id, offlineCopies)}
                              style={styles.iconPad}
                            >
                              <Ionicons
                                name="remove-circle-outline"
                                size={19}
                                color={Palette.textSecondary}
                              />
                            </Pressable>}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
        </ScrollView>
      ) : null}

      {tab === 'albums' ? (
        <FlashList
          data={albums}
          keyExtractor={(item) => item.name}
          contentContainerStyle={{ paddingBottom: bottomPad, paddingHorizontal: 16 }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No albums indexed yet</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => void audioEngine.playQueue(item.tracks, 0)}
              style={({ pressed }) => [styles.entityRow, pressed && styles.pressed]}
            >
              <ArtworkTile seed={item.name} size={52} borderRadius={10} />
              <View style={styles.groupMeta}>
                <Text numberOfLines={1} style={styles.groupTitle}>
                  {item.name}
                </Text>
                <Text numberOfLines={1} style={styles.groupSub}>
                  {item.artist} · {item.tracks.length} track{item.tracks.length === 1 ? '' : 's'}
                </Text>
              </View>
              <Ionicons name="play-circle" size={28} color={Palette.primary} />
            </Pressable>
          )}
        />
      ) : null}

      {tab === 'artists' ? (
        <FlashList
          data={artists}
          keyExtractor={(item) => item.name}
          contentContainerStyle={{ paddingBottom: bottomPad, paddingHorizontal: 16 }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No artists indexed yet</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => void audioEngine.playQueue(item.tracks, 0)}
              style={({ pressed }) => [styles.entityRow, pressed && styles.pressed]}
            >
              <ArtworkTile seed={`artist-${item.name}`} size={52} borderRadius={26} />
              <View style={styles.groupMeta}>
                <Text numberOfLines={1} style={styles.groupTitle}>
                  {item.name}
                </Text>
                <Text numberOfLines={1} style={styles.groupSub}>
                  {item.tracks.length} song{item.tracks.length === 1 ? '' : 's'}
                </Text>
              </View>
              <Ionicons name="play-circle" size={28} color={Palette.primary} />
            </Pressable>
          )}
        />
      ) : null}

      {tab === 'drives' ? (
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}>
          <View style={styles.createPlaylistCard}>
            <View style={styles.drivesTopRow}>
              <View style={styles.groupMeta}>
                <Text style={styles.cardHeading}>Mirelune Server Drives</Text>
                <Text style={styles.cardSub}>
                  {activeUrl
                    ? `Connected to ${activeUrl}`
                    : 'Connect to your Mirelune FastAPI server (:38468) to inspect mounted drives.'}
                </Text>
              </View>
              {activeUrl ? (
                <View style={styles.drivesActionsCol}>
                  <Pressable
                    disabled={remoteScanSubmitting}
                    onPress={() => void dispatchRemoteDriveScan()}
                    style={[styles.primaryBtn, remoteScanSubmitting && styles.disabledBtn]}
                  >
                    {remoteScanSubmitting ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Scan All</Text>
                    )}
                  </Pressable>
                  {uploadButton}
                </View>
              ) : null}
            </View>
          </View>

          {drives.map((drive) => {
            const isS3 = drive.kind === 's3_bucket';
            const pct =
              drive.total_bytes > 0
                ? Math.min(100, Math.round((drive.used_bytes / drive.total_bytes) * 100))
                : 0;
            return (
              <View key={drive.mount_path} style={styles.groupCard}>
                <View style={styles.driveHead}>
                  <View style={styles.driveTitleRow}>
                    <Ionicons
                      name={isS3 ? 'cloud-outline' : 'hardware-chip-outline'}
                      size={18}
                      color={Palette.primary}
                    />
                    <Text style={styles.groupTitle}>{drive.label}</Text>
                  </View>
                  <View style={styles.rwBadge}>
                    <Text style={styles.rwText}>
                      {isS3 ? 'S3 / R2' : drive.writable ? 'RW' : drive.readable ? 'RO' : 'LOCKED'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.drivePath}>{drive.mount_path}</Text>
                {isS3 ? (
                  <Text style={styles.groupSub}>
                    {formatBytes(drive.used_bytes)} stored in secondary S3 object storage
                  </Text>
                ) : (
                  <>
                    <View style={styles.capacityBar}>
                      <View style={[styles.capacityFill, { width: `${pct}%` }]} />
                    </View>
                    <Text style={styles.groupSub}>
                      {formatBytes(drive.free_bytes)} free of {formatBytes(drive.total_bytes)}
                    </Text>
                  </>
                )}
              </View>
            );
          })}

          {recentScans.length > 0 ? (
            <View style={styles.groupCard}>
              <Text style={styles.cardHeading}>Recent Dramatiq Scans</Text>
              {recentScans.map((job) => (
                <View key={job.id} style={styles.scanJobRow}>
                  <Text style={styles.scanJobId}>{job.id.slice(0, 8)}</Text>
                  <Text style={styles.scanJobMeta}>
                    Found {job.files_found} · Indexed {job.tracks_indexed}
                  </Text>
                  <Text style={styles.scanJobStatus}>{job.status.toUpperCase()}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : null}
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
        playlistOnly={tab === 'playlists' && !!selectedTrack && !availableTrack(selectedTrack.id)}
        contextTracks={
          tab === 'playlists' && expandedPlaylist
            ? playlistTracks(expandedPlaylist.trackIds)
            : sortedTracks
        }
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
  tabStripScroll: {
    flexGrow: 0,
  },
  tabStrip: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  subTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Palette.glassCard,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  subTabActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  subTabText: {
    color: Palette.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  subTabTextActive: {
    color: '#FFFFFF',
  },
  trackControls: {
    gap: 10,
    paddingBottom: 6,
  },
  filterChipsRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Palette.glassCard,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  filterPillActive: {
    backgroundColor: Palette.text,
    borderColor: Palette.text,
  },
  filterPillText: {
    color: Palette.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  filterPillTextActive: {
    color: Palette.bg,
  },
  utilityRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 8,
  },
  rescanGroup: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  utilityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  utilityBtnText: {
    color: Palette.text,
    fontSize: 11.5,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  createPlaylistCard: {
    backgroundColor: Palette.glassCard,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    gap: 8,
  },
  cardHeading: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '800',
  },
  cardSub: {
    color: Palette.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  primaryBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  groupCard: {
    backgroundColor: Palette.glassCard,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    gap: 8,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  groupMeta: {
    flex: 1,
    gap: 2,
  },
  groupTitle: {
    color: Palette.text,
    fontSize: 15,
    fontWeight: '700',
  },
  groupSub: {
    color: Palette.textSecondary,
    fontSize: 12,
  },
  playMiniBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPad: {
    minHeight: 40,
    minWidth: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistTracksWrap: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: Palette.border,
    gap: 8,
  },
  playlistTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  playlistTrackMain: {
    minHeight: 44,
    justifyContent: 'center',
    flex: 1,
  },
  playlistTrackTitle: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  playlistTrackArtist: {
    color: Palette.textSecondary,
    fontSize: 11.5,
  },
  entityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: Palette.border,
  },
  drivesTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  drivesActionsCol: {
    gap: 6,
    alignItems: 'flex-end',
  },
  driveHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  driveTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rwBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  rwText: {
    color: Palette.textSecondary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  drivePath: {
    color: Palette.textMuted,
    fontSize: 11.5,
  },
  capacityBar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  capacityFill: {
    height: '100%',
    backgroundColor: Palette.primary,
  },
  scanJobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderColor: Palette.border,
  },
  scanJobId: {
    color: Palette.textMuted,
    fontSize: 11.5,
  },
  scanJobMeta: {
    color: Palette.textSecondary,
    fontSize: 12,
  },
  scanJobStatus: {
    color: Palette.emerald,
    fontSize: 11,
    fontWeight: '800',
  },
  emptyBox: {
    padding: 32,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  emptySub: {
    color: Palette.textSecondary,
    fontSize: 12.5,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
});
