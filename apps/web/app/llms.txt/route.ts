import {
  absoluteUrl,
  androidRelease,
  contribute,
  repository,
  siteUrl,
} from "@/lib/links"
import { homeDescription } from "@/lib/seo"

export const dynamic = "force-static"

export function GET() {
  return new Response(
    `# Mirelune

> ${homeDescription}

Android is available now. iOS and desktop releases are planned. Mirelune plays the listener's own collection without a subscription. Local playback works without a server.

The optional server runs with Docker Compose. The admin dashboard uses port 38466. The mobile API on port 38468 allows streaming and uploads without a login. Keep it on a trusted network and restrict remote access with Tailscale Serve.

## Getting started

- [Mirelune and app screenshots](${siteUrl})
- [Frequently asked questions](${absoluteUrl("/#faq")})
- [Android releases](${androidRelease})
- [Quick server start guide with Kiri](${absoluteUrl("/docs#quick-start")})
- [Manual Docker Compose setup](${absoluteUrl("/docs#requirements")})
- [Connect the Android player](${absoluteUrl("/docs#android")})
- [Tailscale setup](${absoluteUrl("/docs#tailscale")})
- [Troubleshooting](${absoluteUrl("/docs#troubleshooting")})

## Project

- [Source code](${repository})
- [MIT license](${repository}/blob/master/LICENSE)
- [Contributor guide](${contribute})
- [Security reporting](${repository}/blob/master/SECURITY.md)
`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } }
  )
}
