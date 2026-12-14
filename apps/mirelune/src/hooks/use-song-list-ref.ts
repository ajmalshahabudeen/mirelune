import type { FlashListRef } from '@shopify/flash-list';
import { useLayoutEffect, useRef } from 'react';

import type { SourceFilter, Track } from '@/types/music';

export function useSongListRef(source: SourceFilter) {
  const listRef = useRef<FlashListRef<Track>>(null);
  const previousSource = useRef(source);

  useLayoutEffect(() => {
    if (previousSource.current === source) return;
    previousSource.current = source;
    listRef.current?.scrollToTop({ animated: false });
  }, [source]);

  return listRef;
}
