import { expect, test } from 'bun:test';
import {
  analyzeMusic,
  applyDownloadProgress,
  downloadHistory,
  queueMusic,
} from '../src/services/music-downloads';

test('analysis does not enqueue, and confirmation only sends selected preview IDs', async () => {
  const requests = [];
  const api = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push([path, request.method === 'GET' ? null : await request.json()]);
      if (path.endsWith('analyze')) {
        return Response.json({ preview_id: 'example', songs: [{ id: 'one' }, { id: 'two' }] });
      }
      return Response.json({ jobs: [{ id: 'download' }], more: false });
    },
  });
  try {
    const server = api.url.origin;
    const { signal } = new AbortController();
    const link = 'https://music.youtube.com/playlist?list=PLexample';
    const preview = await analyzeMusic(server, '  ' + link, signal);
    expect(requests).toEqual([['/api/downloads/analyze', { url: link }]]);
    await queueMusic(server, preview, new Set(['two', 'unrelated']));
    expect(requests[1]).toEqual(['/api/downloads', { preview_id: 'example', video_ids: ['two'] }]);
    const data = await downloadHistory(server, 50, signal);
    expect(data.jobs[0].id).toBe('download');
  } finally {
    api.stop(true);
  }
});

test('late or malformed progress cannot replace a saved or more recent job', () => {
  const start = {
    jobs: [
      { id: 'a', progress: 0, status: 'queued' },
      { id: 'b', progress: 100, status: 'completed', finished_at: 'today' },
    ],
  };
  const progress = { id: 'a', status: 'downloading', progress: 40 };
  const next = applyDownloadProgress(start, progress);
  expect(start.jobs[0].progress).toBe(0);
  expect(next.jobs[0].progress).toBe(40);
  expect(applyDownloadProgress(next, { ...progress, progress: 5 })).toEqual(next);
  expect(applyDownloadProgress(next, { ...progress, id: 'b' })).toEqual(next);
  expect(applyDownloadProgress(next, { ...progress, progress: NaN })).toEqual(next);
});
