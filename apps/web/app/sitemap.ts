import type { MetadataRoute } from "next"

import { absoluteUrl, siteUrl } from "@/lib/links"
import { screens } from "@/lib/screens"

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: siteUrl,
      images: screens.map(({ file }) =>
        absoluteUrl(`/screenshots/${file}.png`)
      ),
    },
    {
      url: absoluteUrl("/docs"),
      images: [absoluteUrl("/screenshots/server-settings.png")],
    },
  ]
}
