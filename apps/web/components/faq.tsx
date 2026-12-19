import { ArrowUpRightIcon, PlusIcon } from "@phosphor-icons/react/ssr"
import Link from "next/link"

import { absoluteUrl, androidRelease, repository } from "@/lib/links"
import { JsonLd } from "./json-ld"

const questions = [
  {
    question: "Is Mirelune free and open source?",
    answer:
      "Yes. The Android player and server are free under the MIT license. You can read the code, change it and run your own copy without a subscription. If you rent a server or use paid storage, you pay that provider separately.",
  },
  {
    question: "Can I listen on Android without a server or an account?",
    answer:
      "Yes. Give Mirelune permission to read audio on your phone and your songs appear in the library. You can play them offline without signing in, uploading them or running a server.",
  },
  {
    question: "Is self-hosting a music server worth it?",
    answer:
      "If your collection is too big for your phone, you can keep it on a home computer, stream any album and save just the tracks you need for a trip. You control access and backups. The computer needs to stay on while you stream.",
    link: { href: "/docs", label: "Set up your music server" },
  },
  {
    question: "Can Mirelune replace a music streaming subscription?",
    answer:
      "If you mostly listen to music you own, you can stream your collection without a monthly fee. You supply the songs. Mirelune doesn’t include a commercial music catalog or unlock downloads from subscription services.",
  },
  {
    question: "How do I keep my music library private?",
    answer:
      "You can keep every file on your phone or your own drives without uploading music to a cloud service. The admin dashboard requires a login, but the mobile API allows streaming and uploads without one. Keep both ports off the public internet and limit access to devices you trust.",
  },
  {
    question: "Can I stream music away from home with Tailscale?",
    answer:
      "Yes. Connect your Android phone and server to the same private Tailscale network. Use Tailscale Serve to give the music API an HTTPS address, restrict access to trusted listeners and paste the address into Settings → Server Connection → Public Server URL. You don’t need to forward a router port.",
    link: { href: "/docs#tailscale", label: "Follow the Tailscale guide" },
  },
  {
    question: "How do I save server music for offline listening?",
    answer:
      "In the Android app, open the three-dot menu next to a server track and choose Offline save. The song stays playable when your phone loses signal or your server is off. You can choose a different download folder in Settings → Offline save location.",
  },
  {
    question: "Where can I download Mirelune for Android, iOS or desktop?",
    answer:
      "Download the Android APK from the latest GitHub release. iOS and desktop releases are planned. Contributors can help with development, design and testing.",
    link: { href: androidRelease, label: "Get the Android APK" },
  },
]

export function FAQ() {
  return (
    <section
      id="faq"
      className="wrap home-section faq"
      aria-labelledby="faq-title"
    >
      <JsonLd
        data={{
          "@type": "FAQPage",
          "@id": absoluteUrl("/#faq"),
          mainEntity: questions.map(({ question, answer }) => ({
            "@type": "Question",
            name: question,
            acceptedAnswer: { "@type": "Answer", text: answer },
          })),
        }}
      />
      <div>
        <span className="eyebrow">Mirelune FAQ</span>
        <h2 id="faq-title">Frequently asked questions</h2>
        <a className="text-link" href={repository + "/issues"}>
          Ask on GitHub <ArrowUpRightIcon />
        </a>
      </div>
      <div>
        {questions.map(({ question, answer, link }, index) => (
          <details key={question} open={index === 0}>
            <summary>
              {question}
              <PlusIcon aria-hidden="true" weight="bold" />
            </summary>
            <p>{answer}</p>
            {link && (
              <Link className="text-link" href={link.href}>
                {link.label} <ArrowUpRightIcon />
              </Link>
            )}
          </details>
        ))}
      </div>
    </section>
  )
}
