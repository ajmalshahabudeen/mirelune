"use client"

import { useRef, useState } from "react"
import {
  ArrowUpRightIcon,
  GithubLogoIcon,
  ListIcon,
  XIcon,
} from "@phosphor-icons/react/ssr"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { repository } from "@/lib/links"

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Mirelune home">
      <span>
        <Image src="/logo.png" width={78} height={78} alt="" />
      </span>
      Mirelune
    </Link>
  )
}

export function Header() {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()
  return (
    <header
      className="site-header"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a"))
          setOpen(false)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false)
          toggle.current?.focus()
        }
      }}
    >
      <div className="wrap header-inner">
        <Brand />
        <button
          className="menu-toggle"
          ref={toggle}
          aria-controls="navigation"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          {open ? <XIcon size={24} /> : <ListIcon size={24} />}
        </button>
        <nav
          className="site-nav"
          id="navigation"
          aria-label="Main"
          data-open={open}
        >
          <Link href="/#features" scroll={pathname !== "/"}>
            Features
          </Link>
          <Link href="/#screenshots" scroll={pathname !== "/"}>
            Screenshots
          </Link>
          <Link href="/#apps" scroll={pathname !== "/"}>
            Apps
          </Link>
          <Link href="/#faq" scroll={pathname !== "/"}>
            FAQ
          </Link>
          <Link
            href="/docs"
            aria-current={pathname === "/docs" ? "page" : undefined}
          >
            Docs
          </Link>
        </nav>
        <a href={repository} className="github">
          <GithubLogoIcon size={20} weight="fill" /> GitHub{" "}
          <ArrowUpRightIcon size={15} weight="bold" />
        </a>
      </div>
    </header>
  )
}
