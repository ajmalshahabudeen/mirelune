# Mirelune website

From the repository root, run `bun run --cwd apps/web dev`. The homepage is at [localhost:3000](http://localhost:3000) and the server guide is at [/docs](http://localhost:3000/docs). The website runs independently of the music server.

## Replacing the screenshots

The first set comes from the Expo web player at 390 × 806 CSS pixels, captured at 2× with a sample library and original album art. To use phone captures, replace these PNGs in `apps/web/public/screenshots/`. Keep the filenames and use a consistent portrait aspect ratio. The homepage adds the device frame.

| File | View |
| --- | --- |
| `now-playing.png` | Hero and player preview |
| `home.png` | Home with recent tracks |
| `library.png` | Library with the Songs tab open |
| `playlists.png` | Library with a playlist expanded |
| `queue.png` | Up Next over the player |
| `server-settings.png` | Settings → Server Connection in the setup guide |

Use example hostnames and remove personal information before publishing. If the captures change content or aspect ratio, update the alt text and image dimensions in `components/screenshots.tsx` and `app/docs/page.tsx`. Check the phone frame at both desktop and mobile widths.

## Checks

Run `bun run --cwd apps/web lint`, `bun run --cwd apps/web typecheck` and `bun run --cwd apps/web build` from the repository root.
