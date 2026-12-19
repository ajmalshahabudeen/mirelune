import type { Metadata } from "next"

import { absoluteUrl } from "./links"

export const homeDescription =
  "Mirelune is a free, open-source Android music player. Listen offline or stream from your own music server over Wi-Fi or Tailscale without a subscription."

type PageInfo = {
  path: "/" | "/docs"
  title: string
  description: string
  keywords: string[]
  imageAlt: string
}

export function pageMetadata({
  path,
  title,
  description,
  keywords,
  imageAlt,
}: PageInfo): Metadata {
  const url = absoluteUrl(path)
  const image = {
    url: absoluteUrl(
      path === "/" ? "/opengraph-image" : path + "/opengraph-image"
    ),
    alt: imageAlt,
    width: 1200,
    height: 630,
  }

  return {
    title,
    description,
    keywords: ["Mirelune", ...keywords],
    robots: { index: true, follow: true, "max-image-preview": "large" },
    alternates: { canonical: url },
    openGraph: {
      type: path === "/" ? "website" : "article",
      siteName: "Mirelune",
      url,
      title,
      description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  }
}
