import type { RepeatMode, Track } from '@/types/music';

// Native playlist construction creates a media item for every source on the UI
// thread. Start with a few neighbours and extend the lookahead as songs change.
const INITIAL_SIZE = 20;
const PREVIOUS = 4;
const LOOKAHEAD = 12;

export class PlaybackWindow {
  start: number;
  count: number;

  constructor(queue: Track[], index: number, repeat: RepeatMode) {
    const start = queue.length <= INITIAL_SIZE ? 0 : Math.max(0, index - PREVIOUS);
    // Native players prepare item zero before skipTo. A failed earlier stream
    // must never be the first thing prepared when starting a different song.
    this.start = queue.slice(start, index).some((track) => track.source === 'server') ? index : start;
    this.count = Math.min(INITIAL_SIZE, this.capacity(queue, repeat));
  }

  private capacity(queue: Track[], repeat: RepeatMode) {
    return repeat === 'all' ? queue.length : queue.length - this.start;
  }

  queueIndex(slot: number, queue: Track[]) {
    return (this.start + slot) % queue.length;
  }

  nativeIndex(index: number, queue: Track[]) {
    const slot = (index - this.start + queue.length) % queue.length;
    return slot < this.count ? slot : -1;
  }

  initialTracks(queue: Track[]) {
    return Array.from({ length: this.count }, (_, slot) => queue[this.queueIndex(slot, queue)]);
  }

  // Android and web can drop played entries without restarting the current song.
  // On iOS removing earlier items rebuilds AVQueuePlayer, losing the playhead.
  trimHistory(queue: Track[], index: number, removeFirst: () => void) {
    if (this.count <= INITIAL_SIZE) return;
    // Trim in batches. Removing exactly one item after every Next would
    // give consecutive tracks identical (currentIndex, trackCount) snapshots.
    let slot = this.nativeIndex(index, queue);
    while (slot > PREVIOUS) {
      removeFirst();
      this.start = this.queueIndex(1, queue);
      this.count--;
      slot--;
    }
  }

  // Going back or starting a new shuffle pass can leave the entire loaded
  // list ahead of us. Recenter before a skip or edit would rebuild it all.
  hasLargeTail(slot: number) {
    return this.count - slot > INITIAL_SIZE * 2;
  }

  hasSameHistory(previous: Track[], queue: Track[], slot: number) {
    if (previous === queue) return true;
    for (let i = 0; i < slot; i++) {
      if (previous[this.queueIndex(i, previous)] !== queue[this.queueIndex(i, queue)]) return false;
    }
    return true;
  }

  // Native repeat-all is safe only after all logical entries are present.
  loop(queue: Track[], repeat: RepeatMode) {
    if (repeat === 'one') return 'single';
    return repeat === 'all' && this.count === queue.length ? 'all' : 'none';
  }

  desiredCount(queue: Track[], index: number, repeat: RepeatMode) {
    const slot = this.nativeIndex(index, queue);
    const capacity = this.capacity(queue, repeat);
    return Math.min(capacity, Math.max(this.count, slot + LOOKAHEAD + 1));
  }
}
