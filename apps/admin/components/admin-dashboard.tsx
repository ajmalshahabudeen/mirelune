"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowsClockwiseIcon,
  HardDrivesIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  MusicNotesIcon,
  PlayIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Input } from "@workspace/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import { Progress } from "@workspace/ui/components/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";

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
    <div className="bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-col gap-2 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              Mirelune &middot; Kiri Stack
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Mirelune Admin Server
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Multi-drive music indexing and streaming console (Admin :38466 &middot; FastAPI :38468)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                backendOffline
                  ? "secondary"
                  : health?.ok
                    ? "default"
                    : "destructive"
              }
            >
              {backendOffline
                ? "FastAPI Offline"
                : health?.ok
                  ? "All Services Healthy"
                  : "Service Degraded"}
            </Badge>
          </div>
        </header>

        {backendOffline ? (
          <Alert>
            <WarningIcon className="text-primary" />
            <AlertTitle>FastAPI backend (:38468) is not reachable yet.</AlertTitle>
            <AlertDescription>
              Run <code className="rounded bg-muted px-1.5 py-0.5">mirelune-server-start.bat</code>{" "}
              or <code className="rounded bg-muted px-1.5 py-0.5">./mirelune-server-start.sh</code>{" "}
              to boot Kiri, mount all connected physical drives, and start Postgres (:5067), Redis
              (:6367), Dramatiq, FastAPI (:38468), and Admin (:38466).
            </AlertDescription>
          </Alert>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { name: "Next.js Admin", endpoint: "Host :38466", ok: true },
            { name: "FastAPI", endpoint: "Host :38468", ok: !backendOffline && Boolean(health) },
            { name: "PostgreSQL", endpoint: "Internal :5067", ok: Boolean(health?.postgres?.ok) },
            { name: "Redis", endpoint: "Internal :6367", ok: Boolean(health?.redis?.ok) },
            { name: "Dramatiq", endpoint: "Internal Worker", ok: Boolean(health?.dramatiq?.ready) },
          ].map((svc) => (
            <Card key={svc.name} size="sm">
              <CardHeader>
                <CardTitle className="text-sm">{svc.name}</CardTitle>
                <CardAction>
                  <span
                    aria-label={svc.ok ? "Online" : "Offline"}
                    className={cn(
                      "inline-block size-2.5 rounded-full",
                      svc.ok ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                </CardAction>
                <CardDescription className="font-mono text-xs">
                  {svc.endpoint}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </section>

        <Card>
          <CardHeader className="gap-4 sm:flex sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <HardDrivesIcon className="text-primary" />
                Connected Drives &amp; Storage
              </CardTitle>
              <CardDescription className="mt-1">
                Select specific drives or leave all unchecked to scan every readable mount.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Checkbox isSelected={includeSystem} onChange={setIncludeSystem}>
                <span className="text-xs text-muted-foreground">Include OS/System dirs</span>
              </Checkbox>
              <Button
                type="button"
                isDisabled={scanning || backendOffline}
                onPress={handleTriggerScan}
              >
                <ArrowsClockwiseIcon className={scanning ? "animate-spin" : undefined} />
                {scanning ? "Queueing Scan..." : "Scan Drives for Music"}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {statusNote ? (
              <Alert>
                <InfoIcon className="text-primary" />
                <AlertDescription>{statusNote}</AlertDescription>
              </Alert>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {drives.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No mounted drives detected yet.
                </p>
              ) : (
                drives.map((drive) => {
                  const checked = selectedDrives.includes(drive.mount_path);
                  const usedPct =
                    drive.total_bytes > 0
                      ? Math.min(100, Math.round((drive.used_bytes / drive.total_bytes) * 100))
                      : 0;
                  return (
                    <Card
                      key={drive.mount_path}
                      size="sm"
                      className={cn(
                        "transition-colors",
                        checked ? "ring-1 ring-primary bg-primary/5" : "hover:bg-muted/40",
                      )}
                    >
                      <CardHeader>
                        <Checkbox
                          isSelected={checked}
                          onChange={() => toggleDriveSelection(drive.mount_path)}
                        >
                          <span className="font-mono text-sm font-semibold">
                            {drive.label}
                          </span>
                        </Checkbox>
                        <CardAction>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {drive.writable ? "RW" : drive.readable ? "RO" : "NO ACCESS"}
                          </Badge>
                        </CardAction>
                        <CardDescription className="truncate font-mono text-xs">
                          {drive.mount_path}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-2">
                        <Progress
                          value={usedPct}
                          aria-label={`${drive.label} storage usage`}
                          className="gap-1.5"
                        />
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatBytes(drive.free_bytes)} free / {formatBytes(drive.total_bytes)} total
                        </p>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        <section className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Recent Scan Jobs</CardTitle>
              <CardDescription>Last 5 Dramatiq indexing runs</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {jobs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No scan jobs queued yet.</p>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded-xl border border-border bg-muted/40 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-muted-foreground">
                        {job.id.slice(0, 8)}
                      </span>
                      <Badge
                        variant={
                          job.status === "completed"
                            ? "default"
                            : job.status === "failed"
                              ? "destructive"
                              : "secondary"
                        }
                        className="uppercase"
                      >
                        {job.status}
                      </Badge>
                    </div>
                    <p className="mt-2 text-foreground tabular-nums">
                      Found {job.files_found} &middot; Indexed {job.tracks_indexed} &middot; Skipped{" "}
                      {job.errors_skipped}
                    </p>
                    {job.error_message ? (
                      <p className="mt-1 text-destructive">{job.error_message}</p>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="gap-3 sm:flex sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-lg">
                  Indexed Music ({trackTotal})
                </CardTitle>
                <CardDescription>Search and stream tracks across connected drives</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search title, artist, album..."
                    className="w-56 pl-8"
                  />
                </div>
                <NativeSelect
                  aria-label="Filter tracks by drive"
                  value={driveFilter}
                  onChange={(e) => setDriveFilter(e.target.value)}
                >
                  <NativeSelectOption value="">All Drives</NativeSelectOption>
                  {drives.map((d) => (
                    <NativeSelectOption key={d.key} value={d.key}>
                      {d.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {activeTrack ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-primary/35 bg-primary/5 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <MusicNotesIcon className="size-4 text-primary" />
                      Playing: {activeTrack.title}
                      {activeTrack.artist ? ` — ${activeTrack.artist}` : ""}
                    </span>
                    <Badge variant="outline" className="font-mono">
                      {activeTrack.drive_key.toUpperCase()}
                    </Badge>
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

              <Table aria-label="Indexed music tracks">
                <TableHeader>
                  <TableHead id="title" isRowHeader>
                    Title
                  </TableHead>
                  <TableHead id="artist">Artist</TableHead>
                  <TableHead id="drive">Drive</TableHead>
                  <TableHead id="time">Time</TableHead>
                  <TableHead id="play" className="text-right">
                    Play
                  </TableHead>
                </TableHeader>
                <TableBody
                  renderEmptyState={() => (
                    <span className="text-sm text-muted-foreground">
                      No indexed tracks match this filter yet.
                    </span>
                  )}
                >
                  {tracks.map((track) => (
                    <TableRow key={track.id} id={String(track.id)}>
                      <TableCell className="max-w-[220px] truncate font-medium">
                        {track.title}
                      </TableCell>
                      <TableCell className="max-w-[160px] truncate text-muted-foreground">
                        {track.artist ?? "Unknown"}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {track.drive_key.toUpperCase()}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                        {formatDuration(track.duration_seconds)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant={activeTrackId === track.id ? "default" : "outline"}
                          size="xs"
                          onPress={() => setActiveTrackId(track.id)}
                        >
                          <PlayIcon />
                          {activeTrackId === track.id ? "Playing" : "Stream"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
