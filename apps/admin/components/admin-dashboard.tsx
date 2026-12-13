"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

interface ServiceHealth {
  ok: boolean;
  service: string;
  port: number;
  postgres?: { ok: boolean; port: number; error: string | null };
  redis?: { ok: boolean; port: number; error: string | null };
  dramatiq?: { broker: string; queue: string; ready: boolean };
  drives_connected?: number;
}

interface DriveItem {
  key: string;
  label: string;
  mount_path: string;
  kind: string;
  readable: boolean;
  writable: boolean;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
}

interface ScanJobItem {
  id: string;
  status: string;
  drives_requested: string[];
  drives_scanned: string[];
  files_found: number;
  tracks_indexed: number;
  errors_skipped: number;
  error_message: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

interface TrackItem {
  id: number;
  file_path: string;
  drive_key: string;
  file_name: string;
  extension: string;
  size_bytes: number;
  title: string;
  artist: string | null;
  album: string | null;
  duration_seconds: number | null;
  bitrate: number | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index >= 3 ? 1 : 0)} ${units[index]}`;
}

function formatDuration(seconds: number | null): string {
  if (seconds == null || Number.isNaN(seconds)) return "--:--";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function AdminDashboard() {
  const router = useRouter();
  const [health, setHealth] = useState<ServiceHealth | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [selectedDrives, setSelectedDrives] = useState<string[]>([]);
  const [includeSystem, setIncludeSystem] = useState(false);
  const [jobs, setJobs] = useState<ScanJobItem[]>([]);
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [trackTotal, setTrackTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [driveFilter, setDriveFilter] = useState("");
  const [activeTrackId, setActiveTrackId] = useState<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (query.trim()) params.set("q", query.trim());
      if (driveFilter) params.set("drive", driveFilter);

      const [healthRes, drivesRes, scansRes, tracksRes] = await Promise.all([
        fetch("/api/backend/health", { cache: "no-store" }),
        fetch("/api/backend/api/drives", { cache: "no-store" }),
        fetch("/api/backend/api/scans?limit=5", { cache: "no-store" }),
        fetch(`/api/backend/api/tracks?${params.toString()}`, { cache: "no-store" }),
      ]);

      if (healthRes.status === 401) {
        router.push("/login");
        return;
      }

      if (!healthRes.ok && healthRes.status === 503) {
        const body = (await healthRes.json().catch(() => null)) as ServiceHealth | null;
        if (body && body.service === "mirelune-fastapi") {
          setHealth(body);
          setBackendOffline(false);
        } else {
          setBackendOffline(true);
        }
        return;
      }

      setBackendOffline(false);
      if (healthRes.ok) {
        setHealth((await healthRes.json()) as ServiceHealth);
      }
      if (drivesRes.ok) {
        const d = (await drivesRes.json()) as { drives?: DriveItem[] };
        setDrives(d.drives ?? []);
      }
      if (scansRes.ok) {
        const s = (await scansRes.json()) as { jobs?: ScanJobItem[] };
        setJobs(s.jobs ?? []);
      }
      if (tracksRes.ok) {
        const t = (await tracksRes.json()) as { total?: number; tracks?: TrackItem[] };
        setTrackTotal(t.total ?? 0);
        setTracks(t.tracks ?? []);
      }
    } catch {
      setBackendOffline(true);
    }
  }, [driveFilter, query, router]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadDashboard();
    };
    void run();
    const timer = setInterval(() => {
      void run();
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadDashboard]);

  async function handleTriggerScan() {
    setScanning(true);
    setStatusNote(null);
    try {
      const response = await fetch("/api/backend/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          drive_paths: selectedDrives.length > 0 ? selectedDrives : null,
          include_system: includeSystem,
        }),
      });
      if (!response.ok) {
        setStatusNote(`Scan request failed (${response.status})`);
      } else {
        const data = (await response.json()) as { job?: ScanJobItem };
        setStatusNote(`Queued Dramatiq scan job ${data.job?.id.slice(0, 8) ?? ""}`);
        await loadDashboard();
      }
    } catch (error) {
      setStatusNote(error instanceof Error ? error.message : "Failed to queue scan");
    } finally {
      setScanning(false);
    }
  }

  function toggleDriveSelection(mountPath: string) {
    setSelectedDrives((prev) =>
      prev.includes(mountPath) ? prev.filter((item) => item !== mountPath) : [...prev, mountPath],
    );
  }

  const activeTrack = tracks.find((t) => t.id === activeTrackId) ?? null;

  return (
    <div className="bg-zinc-950 text-zinc-100">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-col gap-2 border-b border-zinc-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
              Mirelune &middot; Kiri Stack
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">
              Mirelune Admin Server
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Multi-drive music indexing and streaming console (Admin :38466 &middot; FastAPI :38468)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`rounded-full border px-3 py-1 font-medium ${
                backendOffline
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : health?.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
              }`}
            >
              {backendOffline
                ? "FastAPI Offline"
                : health?.ok
                  ? "All Services Healthy"
                  : "Service Degraded"}
            </span>
          </div>
        </header>

        {backendOffline ? (
          <section className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-5 text-sm text-amber-200">
            <p className="font-medium">FastAPI backend (:38468) is not reachable yet.</p>
            <p className="mt-1 text-amber-300/80">
              Run <code className="rounded bg-black/40 px-1.5 py-0.5">mirelune-server-start.bat</code>{" "}
              or <code className="rounded bg-black/40 px-1.5 py-0.5">./mirelune-server-start.sh</code>{" "}
              to boot Kiri, mount all connected physical drives, and start Postgres (:5067), Redis
              (:6367), Dramatiq, FastAPI (:38468), and Admin (:38466).
            </p>
          </section>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { name: "Next.js Admin", endpoint: "Host :38466", ok: true },
            { name: "FastAPI", endpoint: "Host :38468", ok: !backendOffline && Boolean(health) },
            { name: "PostgreSQL", endpoint: "Internal :5067", ok: Boolean(health?.postgres?.ok) },
            { name: "Redis", endpoint: "Internal :6367", ok: Boolean(health?.redis?.ok) },
            { name: "Dramatiq", endpoint: "Internal Worker", ok: Boolean(health?.dramatiq?.ready) },
          ].map((svc) => (
            <div
              key={svc.name}
              className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-200">{svc.name}</span>
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    svc.ok ? "bg-emerald-400" : "bg-zinc-600"
                  }`}
                />
              </div>
              <p className="mt-2 font-mono text-xs text-zinc-400">{svc.endpoint}</p>
            </div>
          ))}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">Connected Drives &amp; Storage</h2>
              <p className="text-sm text-zinc-400">
                Select specific drives or leave all unchecked to scan every readable mount.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={includeSystem}
                  onChange={(e) => setIncludeSystem(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
                />
                Include OS/System dirs
              </label>
              <button
                type="button"
                disabled={scanning || backendOffline}
                onClick={handleTriggerScan}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanning ? "Queueing Scan..." : "Scan Drives for Music"}
              </button>
            </div>
          </div>

          {statusNote ? (
            <p className="mt-3 text-xs font-medium text-emerald-300">{statusNote}</p>
          ) : null}

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {drives.length === 0 ? (
              <p className="text-sm text-zinc-500">No mounted drives detected yet.</p>
            ) : (
              drives.map((drive) => {
                const checked = selectedDrives.includes(drive.mount_path);
                return (
                  <label
                    key={drive.mount_path}
                    className={`flex cursor-pointer flex-col gap-2 rounded-lg border p-4 transition ${
                      checked
                        ? "border-emerald-500/60 bg-emerald-950/20"
                        : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDriveSelection(drive.mount_path)}
                          className="h-4 w-4 rounded border-zinc-700 bg-zinc-900"
                        />
                        <span className="font-mono text-sm font-semibold text-white">
                          {drive.label}
                        </span>
                      </div>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                        {drive.writable ? "RW" : drive.readable ? "RO" : "NO ACCESS"}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-zinc-400">{drive.mount_path}</p>
                    <p className="text-xs text-zinc-500">
                      {formatBytes(drive.free_bytes)} free / {formatBytes(drive.total_bytes)} total
                    </p>
                  </label>
                );
              })
            )}
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
            <h2 className="text-lg font-semibold text-white">Recent Scan Jobs</h2>
            <div className="mt-4 flex flex-col gap-3">
              {jobs.length === 0 ? (
                <p className="text-sm text-zinc-500">No scan jobs queued yet.</p>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-zinc-400">{job.id.slice(0, 8)}</span>
                      <span
                        className={`rounded px-2 py-0.5 font-semibold uppercase ${
                          job.status === "completed"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : job.status === "failed"
                              ? "bg-rose-500/15 text-rose-300"
                              : "bg-sky-500/15 text-sky-300"
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>
                    <p className="mt-2 text-zinc-300">
                      Found {job.files_found} &middot; Indexed {job.tracks_indexed} &middot; Skipped{" "}
                      {job.errors_skipped}
                    </p>
                    {job.error_message ? (
                      <p className="mt-1 text-rose-400">{job.error_message}</p>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 lg:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Indexed Music ({trackTotal})
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search title, artist, album..."
                  className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500"
                />
                <select
                  value={driveFilter}
                  onChange={(e) => setDriveFilter(e.target.value)}
                  className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100"
                >
                  <option value="">All Drives</option>
                  {drives.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeTrack ? (
              <div className="mt-4 flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-zinc-950 p-3">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span className="font-medium text-emerald-300">
                    Playing: {activeTrack.title}
                    {activeTrack.artist ? ` — ${activeTrack.artist}` : ""}
                  </span>
                  <span className="font-mono text-zinc-500">{activeTrack.drive_key.toUpperCase()}</span>
                </div>
                <audio
                  key={activeTrack.id}
                  controls
                  autoPlay
                  src={`/api/backend/api/tracks/${activeTrack.id}/stream`}
                  className="w-full"
                />
              </div>
            ) : null}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs uppercase text-zinc-500">
                    <th className="py-2 pr-3">Title</th>
                    <th className="py-2 pr-3">Artist</th>
                    <th className="py-2 pr-3">Drive</th>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 text-right">Play</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {tracks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-zinc-500">
                        No indexed tracks match this filter yet.
                      </td>
                    </tr>
                  ) : (
                    tracks.map((track) => (
                      <tr key={track.id} className="hover:bg-zinc-950/50">
                        <td className="max-w-[220px] truncate py-2.5 pr-3 font-medium text-zinc-100">
                          {track.title}
                        </td>
                        <td className="max-w-[160px] truncate py-2.5 pr-3 text-zinc-400">
                          {track.artist ?? "Unknown"}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-zinc-400">
                          {track.drive_key.toUpperCase()}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-zinc-400">
                          {formatDuration(track.duration_seconds)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setActiveTrackId(track.id)}
                            className="rounded border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-emerald-500 hover:text-emerald-300"
                          >
                            {activeTrackId === track.id ? "Playing" : "Stream"}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
