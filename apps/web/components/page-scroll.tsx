"use client"

import { useEffect } from "react"
import Lenis from "lenis"
import { cancelFrame, cubicBezier, frame } from "motion"
import { OverlayScrollbars } from "overlayscrollbars"

export function PageScroll() {
  useEffect(() => {
    const scrollbars = OverlayScrollbars(document.body, {
      overflow: { x: "hidden" },
      scrollbars: {
        theme: "os-theme-mirelune",
        visibility: "visible",
        clickScroll: "instant",
      },
    })

    const lenis = new Lenis({
      lerp: 0.1,
      virtualScroll: (): boolean => !lenis.prefersReducedMotion,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
      anchors: {
        duration: 0.8,
        easing: cubicBezier(0.22, 1, 0.36, 1),
        onStart: requestFrame,
      },
    })

    // Use Motion's frame delta so time spent idle never advances a new gesture.
    function tick({ delta }: { delta: number }) {
      lenis.raf(lenis.time + delta)
      if (lenis.isSmooth) requestFrame()
    }
    function requestFrame() {
      frame.update(tick)
    }
    lenis.on("virtual-scroll", requestFrame)

    // Let dragging the thumb or navigating back immediately take over.
    function interrupt() {
      if (lenis.isSmooth) lenis.reset()
    }
    window.addEventListener("pointerdown", interrupt, true)
    window.addEventListener("popstate", interrupt)

    return () => {
      window.removeEventListener("pointerdown", interrupt, true)
      window.removeEventListener("popstate", interrupt)
      cancelFrame(tick)
      lenis.destroy()
      scrollbars.destroy()
    }
  }, [])

  return null
}
