import React from 'react';

import { MireluneDialog } from '@/components/MireluneDialog';
import { useAuthStore } from '@/store/useAuthStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaylistStore } from '@/store/playlist-store';

interface SyncAuthPromptModalProps {
  visible: boolean;
  onClose: () => void;
  onSignIn: () => void;
}

export function SyncAuthPromptModal({
  visible,
  onClose,
  onSignIn,
}: SyncAuthPromptModalProps) {
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const likesCount = useLibraryStore((s) => s.favoriteIds.length);
  const playlistsCount = usePlaylistStore((s) => s.playlists.length);

  const deviceSummary =
    likesCount > 0 || playlistsCount > 0
      ? `${likesCount} ${likesCount === 1 ? 'liked song' : 'liked songs'} · ${playlistsCount} ${
          playlistsCount === 1 ? 'playlist' : 'playlists'
        } ready to sync`
      : 'Likes and playlists will sync automatically once signed in';

  return (
    <MireluneDialog
      visible={visible}
      onClose={onClose}
      closeLabel="Close sign in prompt"
      icon="sync-outline"
      tone="primary"
      title="Sign in to sync"
      subtitle="Mirelune Account Sync"
      body="Your likes and playlists are saved on this device. Sign in to back them up and sync them with your Mirelune server across devices."
      summary={{
        seed: guestSeed,
        avatarTitle: 'Device listener',
        title: 'On this device',
        subtitle: deviceSummary,
        animate: false,
      }}
      cancelLabel="Not now"
      confirmLabel="Sign In"
      confirmIcon="log-in-outline"
      onConfirm={onSignIn}
    />
  );
}
