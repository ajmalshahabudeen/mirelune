import { happy } from 'blobatar/expression';
import React from 'react';

import { MireluneDialog } from '@/components/MireluneDialog';
import { useSyncStore } from '@/store/useSyncStore';

interface LogoutConfirmModalProps {
  visible: boolean;
  displayUsername: string;
  avatarSeed: string;
  email: string;
  signingOut: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Custom Mirelune confirmation dialog shown before signing out of Settings.
 */
export function LogoutConfirmModal({
  visible,
  displayUsername,
  avatarSeed,
  email,
  signingOut,
  onClose,
  onConfirm,
}: LogoutConfirmModalProps) {
  const pendingLikes = useSyncStore((s) => s.pendingLikes);
  const pendingPlaylists = useSyncStore((s) => s.pendingPlaylists);
  const pendingCount =
    Object.keys(pendingLikes).length + Object.keys(pendingPlaylists).length;

  const body =
    pendingCount > 0
      ? `Your on-device music stays intact, but ${pendingCount} pending sync ${
          pendingCount === 1 ? 'change has' : 'changes have'
        } not uploaded yet and cloud-synced items will hide until you sign back in.`
      : 'Your on-device music and local playlists remain on this device. Cloud-synced likes and playlists stay on your server and hide until you sign back in.';

  return (
    <MireluneDialog
      visible={visible}
      onClose={onClose}
      closeLabel="Close logout confirmation"
      closeDisabled={signingOut}
      icon="log-out-outline"
      tone="destructive"
      title="Log out of Mirelune?"
      subtitle="Mirelune Account"
      body={body}
      summary={{
        seed: avatarSeed,
        avatarTitle: `${displayUsername} avatar`,
        title: displayUsername,
        subtitle: email,
        animate: false,
        expression: happy,
      }}
      cancelLabel="Cancel"
      confirmLabel="Logout"
      confirmIcon="log-out-outline"
      confirmLoading={signingOut}
      onConfirm={onConfirm}
    />
  );
}
