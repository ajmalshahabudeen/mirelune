"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon } from "@phosphor-icons/react/ssr"

export function CodeBlock({
  children,
  label = "Terminal",
}: {
  children: string
  label?: string
}) {
  const [status, setStatus] = useState("Copy")
  async function copy() {
    try {
      await navigator.clipboard.writeText(children)
      setStatus("Copied")
    } catch {
      setStatus("Select text to copy")
    }
    setTimeout(() => setStatus("Copy"), 2500)
  }

  return (
    <div className="code-block">
      <div>
        <span>{label}</span>
        <button aria-label={"Copy " + label} type="button" onClick={copy}>
          {status === "Copied" ? <CheckIcon /> : <CopyIcon />}
          <span aria-live="polite">{status}</span>
        </button>
      </div>
      <pre tabIndex={0}>
        <code>{children}</code>
      </pre>
    </div>
  )
}
