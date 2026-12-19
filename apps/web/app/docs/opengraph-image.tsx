import { socialImage } from "@/lib/social-image"

export default function Image() {
  return socialImage(
    ["Music server", "setup guide"],
    "Docker Compose, Android and Tailscale",
    "server-settings"
  )
}
