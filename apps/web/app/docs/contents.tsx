"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

const sections = [
  ["quick-start", "Quick server start guide"],
  ["requirements", "Manual setup"],
  ["install", "Get the project"],
  ["configure", "Configure the server"],
  ["start", "Start the services"],
  ["music", "Add music"],
  ["android", "Connect Android"],
  ["tailscale", "Set up Tailscale"],
  ["maintenance", "Manage the server"],
  ["troubleshooting", "Troubleshooting"],
] as const

export function Contents() {
  const [active, setActive] = useState<string>(sections[0][0])
  useEffect(() => {
    const elements = sections.map(([id]) => document.getElementById(id))
    function highlight() {
      const current = elements
        .filter(
          (element) => element && element.getBoundingClientRect().top < 155
        )
        .at(-1)
      setActive(current?.id ?? sections[0][0])
    }
    highlight()
    window.addEventListener("scroll", highlight, { passive: true })
    return () => window.removeEventListener("scroll", highlight)
  }, [])

  return (
    <nav aria-label="On this page" className="contents">
      <h2>On this page</h2>
      {sections.map(([id, label], i) => (
        <Link
          key={id}
          href={"#" + id}
          scroll={false}
          aria-current={active === id ? "location" : undefined}
        >
          <span>{String(i + 1).padStart(2, "0")}</span>
          {label}
        </Link>
      ))}
    </nav>
  )
}
