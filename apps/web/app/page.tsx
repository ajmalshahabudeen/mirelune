import {
  AndroidLogoIcon,
  AppleLogoIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  CloudArrowDownIcon,
  HardDrivesIcon,
  HeadphonesIcon,
  MonitorIcon,
  MusicNotesIcon,
  WaveformIcon,
} from "@phosphor-icons/react/ssr"
import Link from "next/link"

import { FAQ } from "@/components/faq"
import { JsonLd } from "@/components/json-ld"
import { Gallery, PlayerPreview } from "@/components/screenshots"
import { SoundWave } from "@/components/sound-wave"
import {
  absoluteUrl,
  androidRelease,
  contribute,
  repository,
  siteUrl,
} from "@/lib/links"
import { homeDescription, pageMetadata } from "@/lib/seo"
import "./home.css"

export const metadata = pageMetadata({
  path: "/",
  title: "Mirelune — Free Android Music Player & Self-Hosted Music Server",
  description: homeDescription,
  keywords: [
    "free open-source Android music player",
    "self-hosted music server",
    "offline music player",
    "stream your own music without a subscription",
    "private music streaming with Tailscale",
  ],
  imageAlt: "Mirelune music player on Android showing the Now playing screen",
})

const features = [
  {
    icon: HardDrivesIcon,
    title: "Self-hosted",
    text: "Keep your collection on your own drives or S3 storage.",
  },
  {
    icon: MusicNotesIcon,
    title: "One library",
    text: "Browse songs from your phone and server together.",
  },
  {
    icon: CloudArrowDownIcon,
    title: "Offline playback",
    text: "Save tracks to your phone before you head out.",
  },
  {
    icon: HeadphonesIcon,
    title: "Listen anywhere",
    text: "Stream on home Wi-Fi or connect through Tailscale.",
  },
]

export default function Page() {
  return (
    <main id="main">
      <JsonLd
        data={{
          "@graph": [
            { "@type": "WebSite", name: "Mirelune", url: siteUrl },
            {
              "@type": "MobileApplication",
              name: "Mirelune",
              url: siteUrl,
              description: homeDescription,
              operatingSystem: "Android",
              applicationCategory: "MultimediaApplication",
              downloadUrl: androidRelease,
              license: repository + "/blob/master/LICENSE",
              image: absoluteUrl("/android-chrome-512x512.png"),
              screenshot: absoluteUrl("/screenshots/now-playing.png"),
              isAccessibleForFree: true,
              offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
            },
          ],
        }}
      />
      <section className="hero" aria-labelledby="hero-title">
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="eyebrow">
              <WaveformIcon weight="bold" size={23} /> Self-hosted music player
            </div>
            <h1 id="hero-title">
              Your music.
              <br />
              <span>Your rules.</span>
            </h1>
            <p>
              Mirelune is a free, open-source Android music player. Play local
              files or stream from your own server without a subscription.
            </p>
            <div className="actions">
              <a className="button primary" href={androidRelease}>
                <AndroidLogoIcon weight="fill" size={24} /> Get for Android
              </a>
              <Link className="button" href="/docs">
                <BookOpenIcon size={21} /> Server setup
              </Link>
            </div>
            <Link className="upcoming" href="#apps" scroll={false}>
              <AppleLogoIcon size={19} weight="fill" /> iOS
              <MonitorIcon size={19} /> Desktop
              <span>Coming soon</span>
            </Link>
          </div>
          <div className="artwork">
            <SoundWave />
            <div className="vinyl" aria-hidden="true">
              <div className="record-label">
                <WaveformIcon weight="fill" />
                <span>MIRELUNE</span>
              </div>
            </div>
            <PlayerPreview />
          </div>
        </div>
      </section>

      <section id="features" aria-label="Features">
        <div className="wrap features">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <Icon size={30} />
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="screenshots" className="wrap home-section">
        <span className="eyebrow">App screenshots</span>
        <h2>Inside Mirelune</h2>
        <Gallery />
      </section>

      <section id="apps" className="wrap home-section platforms">
        <div>
          <span className="eyebrow">Get the app</span>
          <h2>Pick your platform</h2>
          <p>
            Android is available now. Help bring Mirelune to iOS and desktop by
            contributing code, design, or testing.
          </p>
          <a className="text-link" href={contribute}>
            Contribute on GitHub <ArrowUpRightIcon />
          </a>
        </div>
        <ul>
          <li>
            <a href={androidRelease}>
              <AndroidLogoIcon weight="fill" />
              Android
              <span>
                Get APK <ArrowUpRightIcon />
              </span>
            </a>
          </li>
          <li>
            <AppleLogoIcon weight="fill" />
            iOS<span>Coming soon</span>
          </li>
          <li>
            <MonitorIcon />
            Desktop<span>Coming soon</span>
          </li>
        </ul>
      </section>

      <FAQ />

      <section className="server-banner">
        <div className="wrap">
          <h2>Set up your music server</h2>
          <div className="actions">
            <Link className="button" href="/docs#tailscale">
              Tailscale guide
            </Link>
            <Link className="button primary" href="/docs">
              Read the docs <ArrowRightIcon weight="bold" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  )
}
