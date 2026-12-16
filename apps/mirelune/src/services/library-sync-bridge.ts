import type { Track, UserPlaylist } from '@/types/music';

export interface LikeMutationEvent {
  added: Track[];
  addedIds?: string[];
  removed: { id: string; track?: Track }[];
}

export type PlaylistMutationEvent =
  | { kind: 'create'; playlist: UserPlaylist; tracks: Track[] }
  | { kind: 'rename'; playlist: UserPlaylist }
  | { kind: 'delete'; playlistId: string }
  | { kind: 'addTracks'; playlist: UserPlaylist; added: Track[] }
  | { kind: 'removeTrack'; playlist: UserPlaylist; removedIds: string[]; tracksSnapshot: Record<string, Track> }
  | { kind: 'bulkRemoveTracks'; playlistIds: string[]; removedIds: string[]; tracksSnapshot: Record<string, Track> };

export interface LibrarySyncHandlers {
  onLikeMutation: (event: LikeMutationEvent) => void;
  onPlaylistMutation: (event: PlaylistMutationEvent) => void;
  onAuthenticated?: (userId: string) => void;
  onSignedOut?: () => void;
  onCatalogUpdated?: () => void;
  onRealtimeUpdate?: (userId?: string, senderClientId?: string) => void;
}

let registeredHandlers: LibrarySyncHandlers | null = null;
let syncHooksSuppressed = false;

export function registerLibrarySyncHandlers(handlers: LibrarySyncHandlers | null): void {
  registeredHandlers = handlers;
}

export function runWithoutSyncHooks<T>(fn: () => T): T {
  const prev = syncHooksSuppressed;
  syncHooksSuppressed = true;
  try {
    return fn();
  } finally {
    syncHooksSuppressed = prev;
  }
}

export async function runWithoutSyncHooksAsync<T>(fn: () => Promise<T>): Promise<T> {
  const prev = syncHooksSuppressed;
  syncHooksSuppressed = true;
  try {
    return await fn();
  } finally {
    syncHooksSuppressed = prev;
  }
}

export function areSyncHooksSuppressed(): boolean {
  return syncHooksSuppressed;
}

export function notifyLikeMutation(event: LikeMutationEvent): void {
  if (syncHooksSuppressed || !registeredHandlers) return;
  try {
    registeredHandlers.onLikeMutation(event);
  } catch {
    // Sync listener errors must never block local UI mutations.
  }
}

export function notifyPlaylistMutation(event: PlaylistMutationEvent): void {
  if (syncHooksSuppressed || !registeredHandlers) return;
  try {
    registeredHandlers.onPlaylistMutation(event);
  } catch {
    // Sync listener errors must never block local UI mutations.
  }
}

export function notifyUserAuthenticated(userId: string): void {
  if (!registeredHandlers?.onAuthenticated) return;
  try {
    registeredHandlers.onAuthenticated(userId);
  } catch {
    // Non-fatal
  }
}

export function notifyUserSignedOut(): void {
  if (!registeredHandlers?.onSignedOut) return;
  try {
    registeredHandlers.onSignedOut();
  } catch {
    // Non-fatal
  }
}

export function notifyCatalogUpdated(): void {
  if (syncHooksSuppressed || !registeredHandlers?.onCatalogUpdated) return;
  try {
    registeredHandlers.onCatalogUpdated();
  } catch {
    // Non-fatal
  }
}

export function notifyRealtimeLibraryUpdate(
  userId?: unknown,
  senderClientId?: unknown,
): void {
  if (!registeredHandlers?.onRealtimeUpdate) return;
  try {
    registeredHandlers.onRealtimeUpdate(
      typeof userId === 'string' ? userId : undefined,
      typeof senderClientId === 'string' ? senderClientId : undefined,
    );
  } catch {
    // Non-fatal
  }
}
