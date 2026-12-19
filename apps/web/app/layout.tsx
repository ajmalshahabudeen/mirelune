import type { Metadata } from "next"
import { Manrope } from "next/font/google"
import Link from "next/link"

import { Brand, Header } from "@/components/header"
import { PageScroll } from "@/components/page-scroll"
import { contribute, repository } from "@/lib/links"
import "lenis/dist/lenis.css"
import "overlayscrollbars/overlayscrollbars.scriptingenabled.css"
import "./globals.css"

const manrope = Manrope({ subsets: ["latin"] })

export const metadata: Metadata = {
  title: {
    default: "Mirelune — Self-hosted music player for Android",
    template: "%s · Mirelune",
  },
  description:
    "Play songs from your Android phone and your own music server in one open-source player. Stream over Wi-Fi or Tailscale and save songs offline.",
  icons: { apple: "/apple-touch-icon.png" },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={manrope.className}
      data-overlayscrollbars-initialize=""
    >
      <body data-overlayscrollbars-initialize="">
        <PageScroll />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        {children}
        <footer className="site-footer">
          <div className="wrap footer-inner">
            <Brand />
            <nav aria-label="Footer">
              <Link href="/docs">Docs</Link>
              <a href={contribute}>Contribute</a>
              <a href={repository + "/issues"}>Support</a>
              <a href={repository + "/blob/master/LICENSE"}>MIT License</a>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  )
}
