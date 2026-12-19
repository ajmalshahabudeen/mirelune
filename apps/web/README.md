# Mirelune website

From the repository root, run `bun run --cwd apps/web dev`. The homepage is at [localhost:3000](http://localhost:3000) and the server guide is at [/docs](http://localhost:3000/docs). The website runs independently of the music server.

## Search and sharing

Change `siteUrl` in [lib/links.ts](lib/links.ts) when moving to a new domain. Rebuild and redeploy to update canonical URLs, search metadata, structured data, `/robots.txt`, `/sitemap.xml` and `/llms.txt`. Set the new domain in your hosting provider and redirect the old domain to the matching paths.

The Google Search Console verification token lives in [app/layout.tsx](app/layout.tsx). After deploying, confirm ownership in Search Console and submit `/sitemap.xml` for the active property.

Edit the questions in [components/faq.tsx](components/faq.tsx) to update both the visible FAQ and its structured data. The homepage and docs link previews use the player and settings screenshots below.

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

Use example hostnames and remove personal information before publishing. The gallery and image sitemap share the list in `lib/screens.ts`. Update the alt text there if the captures change. Check image dimensions in `components/screenshots.tsx` and `app/docs/page.tsx` and review the phone frame at both desktop and mobile widths.

## Checks

Run `bun run --cwd apps/web lint`, `bun run --cwd apps/web typecheck` and `bun run --cwd apps/web build` from the repository root.
