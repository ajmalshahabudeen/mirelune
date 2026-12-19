import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

async function imageSource(file: string) {
  const data = await readFile(join(process.cwd(), "public", file), "base64")
  return `data:image/png;base64,${data}`
}

export async function socialImage(
  heading: [string, string],
  caption: string,
  screenshot: string
) {
  const [logo, screen] = await Promise.all([
    imageSource("android-chrome-192x192.png"),
    imageSource(`screenshots/${screenshot}.png`),
  ])

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 108px 0 76px",
        background:
          "radial-gradient(circle at 80% 44%, #9c351b, #280e08 31%, #000 60%)",
        color: "#faf9f7",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            fontSize: 38,
            fontWeight: 700,
            letterSpacing: -2,
          }}
        >
          <div
            style={{
              width: 112,
              height: 112,
              marginLeft: -24,
              marginRight: -10,
              backgroundImage: `url(${logo})`,
              backgroundSize: "cover",
            }}
          />
          Mirelune
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 102,
            fontWeight: 700,
            lineHeight: 1,
            letterSpacing: -6,
            margin: "30px 0 44px",
          }}
        >
          <span>{heading[0]}</span>
          <span style={{ color: "#ff6239" }}>{heading[1]}</span>
        </div>
        <div style={{ fontSize: 28, color: "#ddd4d0", marginBottom: 42 }}>
          {caption}
        </div>
      </div>
      <div
        style={{
          width: 262,
          height: 542,
          backgroundImage: `url(${screen})`,
          backgroundSize: "cover",
          borderRadius: 36,
          border: "5px solid #100c0b",
          boxShadow: "0 0 0 2px #a07462, 0 20px 48px #00000099",
          transform: "rotate(7deg)",
        }}
      />
    </div>,
    { width: 1200, height: 630 }
  )
}
