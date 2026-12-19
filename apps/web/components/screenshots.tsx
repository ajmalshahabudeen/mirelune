"use client"

import { useRef, useState } from "react"
import Image from "next/image"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowsOutSimpleIcon,
  XIcon,
} from "@phosphor-icons/react/ssr"

const screens = [
  {
    file: "now-playing",
    name: "Now playing",
    alt: "Afterglow playing from device storage with FLAC details and playback controls",
  },
  {
    file: "home",
    name: "Home",
    alt: "Mirelune home with recently played albums and songs",
  },
  {
    file: "library",
    name: "Library",
    alt: "Song library with source filters and tabs for playlists, albums and artists",
  },
  {
    file: "playlists",
    name: "Playlists",
    alt: "Night Drive playlist expanded to show six songs",
  },
  {
    file: "queue",
    name: "Up next",
    alt: "Playback queue with controls to move or remove tracks",
  },
]

function Screenshot({
  index,
  fullSize = false,
}: {
  index: number
  fullSize?: boolean
}) {
  const screen = screens[index]!
  return (
    <Image
      src={"/screenshots/" + screen.file + ".png"}
      alt={screen.alt}
      width={780}
      height={1612}
      unoptimized={fullSize}
      sizes={fullSize ? undefined : "(max-width: 850px) 46vw, 280px"}
      loading={index === 0 && !fullSize ? "eager" : "lazy"}
    />
  )
}

function Preview({ index }: { index: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState(index)
  const move = (step: number) =>
    setActive((current) => (current + step + screens.length) % screens.length)
  const hero = index === 0

  return (
    <>
      <button
        className={hero ? "phone" : "thumbnail"}
        aria-label={"Enlarge " + screens[index]!.name + " screenshot"}
        onClick={() => {
          setActive(index)
          dialog.current?.showModal()
        }}
      >
        <Screenshot index={index} />
        {!hero && (
          <span>
            {screens[index]!.name}
            <ArrowsOutSimpleIcon size={17} />
          </span>
        )}
      </button>
      <dialog
        className="viewer"
        data-lenis-prevent=""
        ref={dialog}
        aria-label="App screenshots"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current.close()
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") move(-1)
          if (event.key === "ArrowRight") move(1)
        }}
      >
        <div className="viewer-inner">
          <button
            className="close"
            aria-label="Close screenshot"
            onClick={() => dialog.current?.close()}
          >
            <XIcon />
          </button>
          <Screenshot index={active} fullSize />
          <div className="viewer-controls">
            <button aria-label="Previous screenshot" onClick={() => move(-1)}>
              <ArrowLeftIcon />
            </button>
            <span aria-live="polite">{screens[active]!.name}</span>
            <button aria-label="Next screenshot" onClick={() => move(1)}>
              <ArrowRightIcon />
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}

export function PlayerPreview() {
  return <Preview index={0} />
}

export function Gallery() {
  return (
    <div className="gallery">
      {screens.slice(1).map((screen, i) => (
        <Preview key={screen.file} index={i + 1} />
      ))}
    </div>
  )
}
