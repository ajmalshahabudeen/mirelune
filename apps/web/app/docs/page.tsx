import Image from "next/image"
import Link from "next/link"
import { BookOpenIcon, ShieldWarningIcon } from "@phosphor-icons/react/ssr"

import { JsonLd } from "@/components/json-ld"
import { absoluteUrl, androidRelease, repository } from "@/lib/links"
import { pageMetadata } from "@/lib/seo"
import { CodeBlock } from "./code-block"
import { Contents } from "./contents"
import "./docs.css"

export const metadata = pageMetadata({
  path: "/docs",
  title: "Mirelune Server Setup with Kiri, Docker and Tailscale",
  description:
    "Start a self-hosted music server with the Mirelune Kiri launchers or Docker Compose. Connect Android over Wi-Fi and stream remotely with Tailscale Serve.",
  keywords: [
    "Mirelune server setup",
    "Mirelune quick start with Kiri",
    "self-hosted music server Docker Compose",
    "stream music from PC to Android",
    "Tailscale Serve music streaming",
    "private music library",
  ],
  imageAlt: "Mirelune server setup guide and Android connection settings",
})

const compose =
  "docker compose --env-file apps/admin/.env -f apps/admin/compose.yaml"

const cloneProject = `git clone ${repository}.git
cd mirelune
bun install --frozen-lockfile`

const generateSecrets = `node -e "for(let i=0;i<2;i++) console.log(require('node:crypto').randomBytes(32).toString('hex'))"`

const launcherSource =
  repository + "/blob/master/apps/admin/mirelune-server-start"

export default function Docs() {
  return (
    <main id="main" className="wrap docs">
      <JsonLd
        data={{
          "@type": "TechArticle",
          headline: metadata.title,
          description: metadata.description,
          url: absoluteUrl("/docs"),
          image: absoluteUrl("/docs/opengraph-image"),
          inLanguage: "en",
        }}
      />
      <Contents />
      <article>
        <header>
          <div className="eyebrow">
            <BookOpenIcon size={20} /> Documentation
          </div>
          <h1>Set up your music server</h1>
          <p>
            Start with Kiri to scan connected drives, or use the{" "}
            <Link href="#requirements" scroll={false}>
              manual Docker Compose setup
            </Link>{" "}
            to choose which folders to share. Already streaming over Wi-Fi?{" "}
            <Link href="#tailscale" scroll={false}>
              Skip to Tailscale
            </Link>
            .
          </p>
        </header>

        <section id="quick-start">
          <h2>Quick server start guide</h2>
          <p>
            Install <a href="https://runkiri.com/">Kiri</a> on the computer that
            holds your music. Open Kiri and finish setup. Windows requires WSL
            2. On macOS and Linux, use Bash 4 or newer (
            <code>bash --version</code>) and <code>curl</code>.
          </p>

          <h3>1. Clone the repository</h3>
          <p>
            Install <a href="https://git-scm.com/downloads">Git</a>,{" "}
            <a href="https://bun.sh/">Bun 1.3.14</a> and{" "}
            <a href="https://nodejs.org/en/download">Node.js 22.x</a> (22.13 or
            later). In a new terminal, check that{" "}
            <code>kiri engine status --json</code> and{" "}
            <code>docker compose version</code> work, then clone Mirelune.
          </p>
          <CodeBlock>{cloneProject}</CodeBlock>

          <h3>2. Set private credentials</h3>
          <p>
            Skip this step if you already configured{" "}
            <code>apps/admin/.env</code>. For a new server, copy{" "}
            <code>apps/admin/.env.example</code> to <code>apps/admin/.env</code>{" "}
            and generate two random values locally.
          </p>
          <CodeBlock label="Generate two secrets">{generateSecrets}</CodeBlock>
          <p>
            In <code>apps/admin/.env</code>, replace both occurrences of{" "}
            <code>change_me_postgres_password</code> with the first value. Set{" "}
            <code>BETTER_AUTH_SECRET</code> to the second value and save the
            file.
          </p>

          <h3>3. Run the launcher for your computer</h3>
          <aside className="notice">
            <ShieldWarningIcon size={23} />
            <div>
              <strong>Check drive access before starting</strong>
              <p>
                The launcher switches Docker to the <code>kiri</code> context
                and gives the API and worker read/write access to detected
                drives. This can include your system drive or home folder. For a
                single read-only music folder, use{" "}
                <Link href="#requirements" scroll={false}>
                  manual setup
                </Link>
                .
              </p>
              <p>
                Keep the server on a trusted network. Anyone who can reach the
                music API can stream and upload without a login. Avoid public
                links such as Kiri Share.
              </p>
            </div>
          </aside>
          <p>
            Connect your music drives. From the <code>mirelune</code> folder,
            run the command for your system.
          </p>
          <CodeBlock label="Windows · PowerShell">
            {String.raw`.\apps\admin\mirelune-server-start.bat`}
          </CodeBlock>
          <CodeBlock label="macOS / Linux · Bash 4+">
            bash apps/admin/mirelune-server-start.sh
          </CodeBlock>
          <p>
            The launcher builds the images, starts the services and checks their
            health. You can review{" "}
            <a href={launcherSource + ".bat"}>mirelune-server-start.bat</a>, its{" "}
            <a
              href={
                repository +
                "/blob/master/apps/admin/scripts/mirelune-server-start.ps1"
              }
            >
              PowerShell script
            </a>{" "}
            and <a href={launcherSource + ".sh"}>mirelune-server-start.sh</a> on
            GitHub.
          </p>

          <h3>4. Open the dashboard and scan your music</h3>
          <ol>
            <li>
              Wait for <strong>Prisma schema synchronized</strong> and{" "}
              <strong>Server is LIVE on Kiri!</strong> If you see a database
              warning, check <code>apps/admin/logs/latest.log</code> before
              registering.
            </li>
            <li>
              Open <a href="http://localhost:38466">http://localhost:38466</a>{" "}
              on the server. Register the first account to become the
              administrator, then sign in.
            </li>
            <li>
              In <strong>Scanner &amp; Drives</strong>, select your music drive
              before choosing <strong>Scan Drives for Music</strong>. Leaving
              every drive unchecked scans all readable sources.
            </li>
          </ol>
          <p>
            Continue to{" "}
            <Link href="#android" scroll={false}>
              Connect Android
            </Link>{" "}
            to play your first track. You can skip the manual installation
            sections below.
          </p>
        </section>

        <section id="requirements">
          <h2>Manual setup with Docker Compose</h2>
          <p>
            For local songs, you only need the{" "}
            <a href={androidRelease}>Android APK</a> and permission to read
            audio. To stream from a computer, keep it awake while listening and
            install the following tools on it.
          </p>
          <ul>
            <li>
              <a href="https://git-scm.com/downloads">Git</a>,{" "}
              <a href="https://bun.sh/">Bun 1.3.14</a> and{" "}
              <a href="https://nodejs.org/en/download">Node.js 22.x</a> (22.13
              or later).
            </li>
            <li>
              <a href="https://docs.docker.com/compose/install/">
                Docker with Compose
              </a>
              . Start Docker and check that <code>docker compose version</code>{" "}
              works in your terminal.
            </li>
          </ul>
          <aside className="notice">
            <ShieldWarningIcon size={23} />
            <div>
              <strong>Use a trusted private network</strong>
              <p>
                Anyone who can reach the music API can stream and upload songs
                without signing in. The dashboard login only protects
                administration. Keep ports <code>38466</code> and{" "}
                <code>38468</code> off the public internet. Avoid router port
                forwarding and Tailscale Funnel.
              </p>
            </div>
          </aside>
        </section>

        <section id="install">
          <h2>Get the project</h2>
          <p>
            Open a terminal on the server computer. Run all commands in this
            guide from the repository root after cloning.
          </p>
          <CodeBlock>{cloneProject}</CodeBlock>
        </section>

        <section id="configure">
          <h2>Configure the server</h2>
          <p>
            Make a copy of{" "}
            <a href={repository + "/blob/master/apps/admin/.env.example"}>
              apps/admin/.env.example
            </a>{" "}
            named <code>apps/admin/.env</code>. If the file already exists, keep
            it. Use the command for your shell.
          </p>
          <CodeBlock label="macOS / Linux">
            cp -n apps/admin/.env.example apps/admin/.env
          </CodeBlock>
          <CodeBlock label="PowerShell">
            {
              "if (!(Test-Path apps/admin/.env)) { Copy-Item apps/admin/.env.example apps/admin/.env }"
            }
          </CodeBlock>
          <h3>Set your credentials</h3>
          <p>
            Generate two separate values locally. Paste the first one into both
            password positions below and the second into{" "}
            <code>BETTER_AUTH_SECRET</code>.
          </p>
          <CodeBlock>{generateSecrets}</CodeBlock>
          <CodeBlock label="apps/admin/.env · replace the placeholders">{`POSTGRES_USER=db_user
POSTGRES_PASSWORD=YOUR_DB_PASSWORD
POSTGRES_DB=mirelune
DATABASE_URL="postgresql://db_user:YOUR_DB_PASSWORD@127.0.0.1:5067/mirelune?schema=public"
BETTER_AUTH_SECRET=YOUR_SECOND_SECRET
BETTER_AUTH_URL=http://localhost:38466
NEXT_PUBLIC_BETTER_AUTH_URL=http://localhost:38466`}</CodeBlock>
          <p>
            Keep <code>127.0.0.1</code> in the database URL for Prisma on the
            host. Compose supplies the internal hostname to the containers. Keep
            the file private and back up your secrets. Set <code>SMTP_*</code>{" "}
            for password reset emails and <code>GOOGLE_CLIENT_ID</code> and{" "}
            <code>GOOGLE_CLIENT_SECRET</code> for optional Google sign-in.
          </p>
          <h3>Check the ports</h3>
          <dl className="ports">
            <div>
              <dt>ADMIN_PORT</dt>
              <dd>
                <code>38466</code> Dashboard, sign-in and library sync
              </dd>
            </div>
            <div>
              <dt>FASTAPI_PORT</dt>
              <dd>
                <code>38468</code> Music API, uploads, streaming and WebSocket
              </dd>
            </div>
            <div>
              <dt>POSTGRES_PORT</dt>
              <dd>
                <code>5067</code> PostgreSQL on the server computer only
              </dd>
            </div>
            <div>
              <dt>REDIS_PORT</dt>
              <dd>
                <code>6367</code> Internal queue for background jobs
              </dd>
            </div>
          </dl>
          <p>
            By default,{" "}
            <a href={repository + "/blob/master/apps/admin/compose.yaml"}>
              apps/admin/compose.yaml
            </a>{" "}
            publishes the dashboard and music API on all host interfaces.
            Restrict access to trusted devices. For a Tailscale-only setup,
            prefix each of those two port mappings with <code>127.0.0.1:</code>{" "}
            inside the quotes before starting Docker. This{" "}
            <a href="https://docs.docker.com/engine/network/port-publishing/">
              loopback binding
            </a>{" "}
            disables direct Wi-Fi access.
          </p>
        </section>

        <section id="start">
          <h2>Start the services</h2>
          <p>
            On a fresh install, start PostgreSQL, create the tables, then build
            and start the remaining containers. Wait for each command to finish
            before continuing.
          </p>
          <CodeBlock>{`${compose} up -d --wait postgres
bun run --cwd packages/db --env-file=../../apps/admin/.env db:push
${compose} up -d --build --wait
${compose} ps`}</CodeBlock>
          <p>
            Check that <code>postgres</code>, <code>redis</code>,{" "}
            <code>api</code>, <code>worker</code> and <code>admin</code> are
            running. The{" "}
            <a href="http://localhost:38468/health">music API health check</a>{" "}
            should return <code>mirelune-fastapi</code> with <code>ok</code> set
            to <code>true</code>.
          </p>
          <h3>Create the first administrator</h3>
          <p>
            On the server, open{" "}
            <a href="http://localhost:38466">http://localhost:38466</a>.
            Register the first account here before anyone signs up on Android.
            The first dashboard registration on an empty database gets
            administrator access. Sign in with that account.
          </p>
        </section>

        <section id="music">
          <h2>Add music</h2>
          <ol>
            <li>
              In the dashboard, open{" "}
              <strong>Indexed Music → Upload songs</strong>.
            </li>
            <li>
              Select <strong>Add files</strong> or{" "}
              <strong>Choose a folder</strong>. Start with a few tracks.
            </li>
            <li>
              Choose <strong>Mirelune Storage</strong> and upload. This stores
              files in the <code>mirelune_storage</code> Docker volume. Preview
              a track in <strong>Indexed Music</strong>.
            </li>
          </ol>
          <p>
            Use <strong>Settings → Folders</strong> to hide or show indexed
            server folders. On Android,{" "}
            <strong>Settings → Device Folders</strong> controls songs on the
            phone separately.
          </p>
          <details>
            <summary>Index an existing music folder</summary>
            <p>
              To avoid copying files, mount just the music folder in both{" "}
              <code>api</code> and <code>worker</code>. Add the following line
              under each service’s existing <code>volumes</code> list in{" "}
              <code>apps/admin/compose.yaml</code>. Replace the host path with
              an absolute path such as <code>D:/Music</code> on Windows.
            </p>
            <CodeBlock label="Read-only mount">
              {'- "/home/me/Music:/drives/music:ro"'}
            </CodeBlock>
            <p>
              Keep the existing storage mount. Apply the changes with the{" "}
              <Link href="#maintenance" scroll={false}>
                restart command
              </Link>
              , then select the drive in{" "}
              <strong>Scanner &amp; Drives → Scan Drives for Music</strong>.
              Follow scan progress in the dashboard.
            </p>
          </details>
          <details>
            <summary>Use an S3 bucket or Cloudflare R2</summary>
            <p>
              In <strong>Settings → S3 / R2 Storage</strong>, enable secondary
              storage. Enter the bucket, region, provider endpoint, access key,
              secret and music prefix. Use <strong>Test Connection</strong> and{" "}
              <strong>Save S3 Settings</strong>. Pick the bucket when uploading
              or scan its existing tracks under{" "}
              <strong>Scanner &amp; Drives</strong>. Keep credentials on the
              server.
            </p>
          </details>
        </section>

        <section id="android">
          <h2>Connect Android</h2>
          <p>
            Install the APK under Assets on the{" "}
            <a href={androidRelease}>latest release</a>. Grant audio access to
            include local songs. On your phone, open{" "}
            <strong>Settings → Server Connection</strong>.
          </p>
          <div className="connection">
            <div>
              <h3>On the same Wi-Fi</h3>
              <p>
                Set <strong>LAN Server Port</strong> to <code>38468</code> and
                tap <strong>Scan Local Network</strong>. Look for{" "}
                <strong>LAN ACTIVE</strong>.
              </p>
              <h3>To enter the address yourself</h3>
              <p>
                Find the computer’s Wi-Fi or Ethernet IPv4 address in network
                settings. In <strong>Private LAN Server URL</strong>, enter an
                address like <code>http://192.168.1.50:38468</code> and tap{" "}
                <strong>Save</strong>. On your phone, <code>localhost</code>{" "}
                means the phone itself.
              </p>
              <p>
                Leave <strong>Public Server URL</strong> empty until you set up
                remote access. The app usually finds the login service on port{" "}
                <code>38466</code> automatically.
              </p>
            </div>
            <figure>
              <a
                href="/screenshots/server-settings.png"
                aria-label="View full-size server settings"
              >
                <Image
                  src="/screenshots/server-settings.png"
                  alt="Server Connection fields with example LAN, Tailscale and auth addresses before connecting"
                  width={780}
                  height={1612}
                  unoptimized
                />
              </a>
              <figcaption>Example addresses before connecting</figcaption>
            </figure>
          </div>
          <h3>Play and save a song</h3>
          <p>
            On <strong>Home</strong>, select <strong>Server</strong> and play a
            song. Tap its three dots and choose <strong>Offline save</strong> to
            keep a copy in Downloads. Change the destination for future songs in{" "}
            <strong>Settings → Offline save location</strong>. Sign in to sync
            likes and playlists between devices.
          </p>
        </section>

        <section id="tailscale">
          <h2>Set up Tailscale</h2>
          <p>
            Use{" "}
            <a href="https://tailscale.com/docs/features/tailscale-serve">
              Tailscale Serve
            </a>{" "}
            to reach Mirelune away from home. It gives your music API a private
            HTTPS address without opening a router port.
          </p>
          <h3>1. Connect both devices</h3>
          <p>
            Install <a href="https://tailscale.com/download">Tailscale</a> on
            the server host and the Android phone. Sign in to the same private
            network (tailnet) and check that both devices are online. Restrict
            access in the tailnet policy to trusted listeners on TCP 443.
          </p>
          <p>
            Open <strong>Tailscale admin console → DNS</strong>. Enable MagicDNS
            and under HTTPS Certificates select <strong>Enable HTTPS</strong>.
            Choose a non-sensitive machine name first. Certificate records{" "}
            <a href="https://tailscale.com/docs/how-to/set-up-https-certificates">
              publicly list that name
            </a>
            .
          </p>
          <h3>2. Route HTTPS to the music API</h3>
          <p>
            On the server computer, run <code>tailscale serve status</code>{" "}
            first to check for existing routes. With the HTTPS root on port 443
            free, run the following on the host, outside Docker. Follow any
            authorization link the CLI prints.
          </p>
          <CodeBlock>{`tailscale serve --bg --https=443 http://127.0.0.1:38468
tailscale serve status`}</CodeBlock>
          <p>
            Copy the HTTPS URL printed by Serve. The examples below use{" "}
            <code>stereo.example.ts.net</code>. Substitute your actual host
            everywhere. The{" "}
            <a href="https://tailscale.com/docs/reference/tailscale-cli/serve">
              background option
            </a>{" "}
            keeps this route active after the terminal closes.
          </p>
          <h3>3. Save the remote address in Mirelune</h3>
          <ol>
            <li>
              With Tailscale connected, open{" "}
              <code>https://stereo.example.ts.net/health</code> in the phone
              browser. Check for <code>mirelune-fastapi</code>.
            </li>
            <li>
              In{" "}
              <strong>
                Settings → Server Connection → Public Server URL (no port)
              </strong>
              , paste the base URL below with your hostname. Tap{" "}
              <strong>Save</strong>. The field name refers to the remote
              connection. Access stays inside your tailnet.
            </li>
          </ol>
          <CodeBlock label="Android · Public Server URL">
            https://stereo.example.ts.net
          </CodeBlock>
          <p>
            Omit <code>/health</code> and <code>:38468</code>. The app removes
            explicit ports from this field. Keep{" "}
            <strong>Connection Priority</strong> on{" "}
            <strong>Auto (LAN → Public)</strong> for home and away, or choose{" "}
            <strong>Public Only</strong> for Tailscale-only access.
          </p>
          <p>
            To test, enable <strong>Stream over cellular data</strong> in
            Settings, switch Wi-Fi off, keep Tailscale connected and play a
            server song you haven’t saved offline. Look for{" "}
            <strong>PUBLIC ACTIVE</strong>.
          </p>
          <h3>4. Optional remote sign-in and sync</h3>
          <p>
            Streaming works with the route above. For login and playlist sync
            away from home, also serve the dashboard on a free HTTPS port such
            as <code>8443</code>. Limit that port to trusted users in your
            tailnet policy.
          </p>
          <CodeBlock>
            tailscale serve --bg --https=8443 http://127.0.0.1:38466
          </CodeBlock>
          <p>
            Update these values in the server file with your hostname. The
            WebSocket uses the music API on 443.
          </p>
          <CodeBlock label="apps/admin/.env">{`BETTER_AUTH_URL=https://stereo.example.ts.net:8443
NEXT_PUBLIC_BETTER_AUTH_URL=https://stereo.example.ts.net:8443
NEXT_PUBLIC_WS_URL=wss://stereo.example.ts.net/ws`}</CodeBlock>
          <CodeBlock>{`${compose} up -d --build --wait admin`}</CodeBlock>
          <p>
            Check <code>https://stereo.example.ts.net:8443/api/health</code> for{" "}
            <code>mirelune-admin</code>. Under{" "}
            <strong>
              Settings → Server Connection → Auth Server URL (optional override)
            </strong>{" "}
            enter the following with your hostname and tap <strong>Save</strong>
            . This field keeps the port.
          </p>
          <CodeBlock label="Android · Auth Server URL">
            https://stereo.example.ts.net:8443
          </CodeBlock>
        </section>

        <section id="maintenance">
          <h2>Manage the server</h2>
          <p>
            For Kiri, append <code>--status</code>, <code>--logs</code> or{" "}
            <code>--down</code> to your{" "}
            <Link href="#quick-start" scroll={false}>
              launcher command
            </Link>{" "}
            to check services, follow logs or stop the server. Run the launcher
            again without flags to start it with your drives mounted.
          </p>
          <p>
            For manual Docker Compose installations, use these commands to stop
            the containers or restart them with configuration changes.
          </p>
          <CodeBlock label="Stop">{compose + " stop"}</CodeBlock>
          <CodeBlock label="Start or apply changes">
            {compose + " up -d --build --wait"}
          </CodeBlock>
          <p>
            Back up your music, PostgreSQL database and configuration before
            updates. Avoid{" "}
            <a href="https://docs.docker.com/reference/cli/docker/compose/down/">
              <code>down -v</code>
            </a>
            . It removes the named volumes that hold your library and database.
          </p>
          <details>
            <summary>Turn off remote access</summary>
            <p>
              Run only the commands for the routes you added. Clear the remote
              URLs on Android, restore the two localhost auth URLs in{" "}
              <code>.env</code>, clear <code>NEXT_PUBLIC_WS_URL</code> and apply
              the changes.
            </p>
            <CodeBlock>{`tailscale serve --bg --https=443 off
tailscale serve --bg --https=8443 off`}</CodeBlock>
          </details>
        </section>

        <section id="troubleshooting">
          <h2>Troubleshooting</h2>
          <p>
            Check container health and recent logs first. Remove credentials and
            private details before sharing any output.
          </p>
          <CodeBlock>{`${compose} ps
${compose} logs --tail=80 postgres api worker admin`}</CodeBlock>
          <details>
            <summary>Database setup fails</summary>
            <p>
              Confirm that PostgreSQL is healthy and the credentials and port in{" "}
              <code>DATABASE_URL</code> match the database. The password in the
              environment file initializes a new volume. Changing it later does
              not update an existing database role.
            </p>
          </details>
          <details>
            <summary>My phone cannot find the server</summary>
            <p>
              Open <code>http://192.168.1.50:38468/health</code> with your
              server’s LAN address in the phone browser. Check that both devices
              are on the same network, guest isolation is off, and trusted
              clients can reach the API. A loopback-only binding requires the
              Tailscale route.
            </p>
          </details>
          <details>
            <summary>Wi-Fi works but Tailscale fails</summary>
            <p>
              Check the server is awake and run <code>tailscale status</code>{" "}
              and <code>tailscale serve status</code>. Verify DNS, HTTPS and
              tailnet permissions. The HTTPS root must route{" "}
              <code>/health</code>, <code>/api/*</code> and <code>/ws</code> to
              port <code>38468</code>. Check that the app is not set to{" "}
              <strong>LAN Only</strong>.
            </p>
          </details>
          <details>
            <summary>Streaming works but sign-in fails</summary>
            <p>
              Verify the dashboard’s <code>/api/health</code> endpoint and
              compare the Android auth override with{" "}
              <code>BETTER_AUTH_URL</code>. Include the HTTPS port for remote
              sign-in. Recreate the admin container after changing the
              environment.
            </p>
          </details>
          <p>
            Still stuck? See the{" "}
            <a href={repository + "/blob/master/SUPPORT.md"}>support guide</a>{" "}
            for details to include in a report.
          </p>
        </section>
      </article>
    </main>
  )
}
