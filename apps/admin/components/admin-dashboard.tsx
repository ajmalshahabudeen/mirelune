"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRightIcon,
  ArrowsClockwiseIcon,
  CloudIcon,
  GearSixIcon,
  HardDrivesIcon,
  InfoIcon,
  MusicNotesIcon,
  ShieldCheckIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button, LinkButton } from "@workspace/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemHeader,
  ItemTitle,
} from "@workspace/ui/components/item";
import { Kbd } from "@workspace/ui/components/kbd";
import { Progress } from "@workspace/ui/components/progress";
import { cn } from "@workspace/ui/lib/utils";
import { MireluneLogo } from "@/components/mirelune-logo";
import { useRealtime } from "@/components/realtime-provider";

interface ServiceHealth {
  ok: boolean;
  service: string;
  port: number;
  postgres?: { ok: boolean; port: number; error: string | null };
  redis?: { ok: boolean; port: number; error: string | null };
  dramatiq?: { broker: string; queue: string; ready: boolean };
  drives_connected?: number;
  s3?: {
    enabled: boolean;
    configured: boolean;
    active: boolean;
    provider_name: string;
    bucket: string;
  };
  realtime?: {
    websocket_clients: number;
    redis_pubsub_connected: boolean;
    postgres_listen_connected: boolean;
  };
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

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index >= 3 ? 1 : 0)} ${units[index]}`;
}

export function AdminDashboard() {
  const router = useRouter();
  const { status: wsStatus, subscribe } = useRealtime();
  const [health, setHealth] = useState<ServiceHealth | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [selectedDrives, setSelectedDrives] = useState<string[]>([]);
  const [jobs, setJobs] = useState<ScanJobItem[]>([]);
  const [trackTotal, setTrackTotal] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const [healthRes, drivesRes, scansRes, tracksRes] = await Promise.all([
        fetch("/api/backend/health", { cache: "no-store" }),
        fetch("/api/backend/api/drives", { cache: "no-store" }),
        fetch("/api/backend/api/scans?limit=6", { cache: "no-store" }),
        fetch("/api/backend/api/tracks?limit=1", { cache: "no-store" }),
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
        const t = (await tracksRes.json()) as { total?: number };
        setTrackTotal(t.total ?? 0);
      }
    } catch {
      setBackendOffline(true);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadDashboard();
    };
    void run();
    if (wsStatus === "connected") {
      return () => {
        active = false;
      };
    }
    const timer = setInterval(() => {
      void run();
    }, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadDashboard, wsStatus]);

  useEffect(() => {
    return subscribe((ev) => {
      if (ev.type === "scan.progress" || ev.type === "scan.status") {
        const payload = ev.data as Partial<ScanJobItem> & { job_id?: string };
        const id = payload.id ?? payload.job_id;
        if (!id) return;
        setJobs((prev) => {
          const idx = prev.findIndex((item) => item.id === id);
          if (idx === -1) {
            void loadDashboard();
            return prev;
          }
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx]!,
            ...payload,
            id,
          };
          return updated;
        });
        if (payload.status === "completed" || payload.status === "failed") {
          void loadDashboard();
        }
        return;
      }

      if (
        ev.type === "tracks.updated" ||
        ev.type === "tracks.purged" ||
        ev.type === "tracks.db_changed" ||
        ev.type === "upload.completed" ||
        ev.type === "s3.updated"
      ) {
        void loadDashboard();
      }
    });
  }, [loadDashboard, subscribe]);

  async function handleTriggerScan() {
    setScanning(true);
    setStatusNote(null);
    try {
      const response = await fetch("/api/backend/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          drive_paths: selectedDrives.length > 0 ? selectedDrives : null,
          include_system: false,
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
      prev.includes(mountPath)
        ? prev.filter((item) => item !== mountPath)
        : [...prev, mountPath],
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-foreground">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3.5">
          <MireluneLogo size="lg" priority className="hidden sm:inline-flex" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              Mirelune &middot; Kiri Stack
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Scanner &amp; Connected Drives
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage physical drives and Dramatiq background indexing (Admin :38466 &middot; FastAPI :38468)
            </p>
          </div>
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
          <LinkButton href="/dashboard/settings" variant="outline" size="sm">
            <GearSixIcon />
            Settings &amp; Purge
          </LinkButton>
          <LinkButton href="/dashboard/music" variant="outline" size="sm">
            <MusicNotesIcon />
            Indexed Music ({trackTotal.toLocaleString()})
            <ArrowRightIcon />
          </LinkButton>
        </div>
      </header>

      {backendOffline ? (
        <Alert>
          <WarningIcon className="text-primary" />
          <AlertTitle>FastAPI backend (:38468) is not reachable yet.</AlertTitle>
          <AlertDescription>
            Run <Kbd>mirelune-server-start.bat</Kbd> or <Kbd>./mirelune-server-start.sh</Kbd> to
            boot Kiri, mount all connected physical drives, and start Postgres (:5067), Redis
            (:6367), Dramatiq, FastAPI (:38468), and Admin (:38466).
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { name: "Next.js Admin", endpoint: "Host :38466", ok: true },
          { name: "FastAPI", endpoint: "Host :38468", ok: !backendOffline && Boolean(health) },
          { name: "PostgreSQL", endpoint: "Loopback :5067", ok: Boolean(health?.postgres?.ok) },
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
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <HardDrivesIcon className="text-primary" />
            Connected Drives, Storage &amp; S3
          </CardTitle>
          <CardDescription>
            Select specific drives or S3 storage, or leave all unchecked to scan every readable
            source.
          </CardDescription>
          <CardAction className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="hidden gap-1.5 sm:inline-flex">
              <ShieldCheckIcon className="text-primary" />
              Skips OS dirs
            </Badge>
            <Button
              type="button"
              isDisabled={scanning || backendOffline}
              onPress={handleTriggerScan}
            >
              <ArrowsClockwiseIcon className={scanning ? "animate-spin" : undefined} />
              {scanning ? "Queueing Scan..." : "Scan Drives for Music"}
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          {statusNote ? (
            <Alert>
              <InfoIcon className="text-primary" />
              <AlertDescription>{statusNote}</AlertDescription>
            </Alert>
          ) : null}

          {drives.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HardDrivesIcon />
                </EmptyMedia>
                <EmptyTitle>No mounted drives detected</EmptyTitle>
                <EmptyDescription>
                  Connect drives or enable S3 / R2 storage in Settings to begin indexing.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {drives.map((drive) => {
                const isS3 = drive.kind === "s3_bucket";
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
                      checked ? "bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/40",
                    )}
                  >
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 font-mono text-sm">
                        <Checkbox
                          isSelected={checked}
                          onChange={() => toggleDriveSelection(drive.mount_path)}
                          aria-label={`Select ${drive.label}`}
                        />
                        {isS3 ? <CloudIcon className="size-4 text-primary" /> : null}
                        <span className="truncate">{drive.label}</span>
                      </CardTitle>
                      <CardAction>
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {isS3
                            ? "S3 / R2"
                            : drive.writable
                              ? "RW"
                              : drive.readable
                                ? "RO"
                                : "NO ACCESS"}
                        </Badge>
                      </CardAction>
                      <CardDescription className="truncate font-mono text-xs">
                        {drive.mount_path}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      {isS3 ? (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatBytes(drive.used_bytes)} indexed in secondary object storage
                        </p>
                      ) : (
                        <>
                          <Progress
                            value={usedPct}
                            aria-label={`${drive.label} storage usage`}
                            className="gap-1.5"
                          />
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {formatBytes(drive.free_bytes)} free / {formatBytes(drive.total_bytes)}{" "}
                            total
                          </p>
                        </>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg">Recent Scan Jobs</CardTitle>
            <CardDescription>Last 6 Dramatiq multi-drive indexing runs</CardDescription>
            <CardAction>
              <LinkButton href="/dashboard/music" variant="outline" size="sm">
                Browse Tracks
                <ArrowRightIcon />
              </LinkButton>
            </CardAction>
          </CardHeader>
          <CardContent>
            {jobs.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No scan jobs queued yet</EmptyTitle>
                  <EmptyDescription>
                    Start a scan above to discover music across your drives and S3 buckets.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ItemGroup className="grid gap-3 sm:grid-cols-2">
                {jobs.map((job) => (
                  <Item key={job.id} variant="muted" size="sm">
                    <ItemContent>
                      <ItemHeader>
                        <ItemTitle className="font-mono text-xs text-muted-foreground">
                          {job.id.slice(0, 8)}
                        </ItemTitle>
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
                      </ItemHeader>
                      <ItemDescription className="text-xs font-medium text-foreground tabular-nums">
                        Found {job.files_found} &middot; Indexed {job.tracks_indexed} &middot;{" "}
                        Skipped {job.errors_skipped}
                      </ItemDescription>
                      {job.error_message ? (
                        <ItemDescription className="text-xs text-destructive">
                          {job.error_message}
                        </ItemDescription>
                      ) : null}
                    </ItemContent>
                  </Item>
                ))}
              </ItemGroup>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MusicNotesIcon className="text-primary" />
              Music Library Summary
            </CardTitle>
            <CardDescription>Dedicated player &amp; filterable catalog</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Item variant="muted">
              <ItemContent>
                <ItemDescription>Total Indexed Tracks</ItemDescription>
                <p className="text-3xl font-semibold tracking-tight tabular-nums">
                  {trackTotal.toLocaleString()}
                </p>
              </ItemContent>
            </Item>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Search tracks by title, artist, album, drive, or format and stream audio directly in
              the dedicated Music Library page. Windows, Program Files, AppData, and Linux system
              directories are skipped automatically.
            </p>
            <LinkButton href="/dashboard/music" className="w-full">
              <MusicNotesIcon />
              Open Indexed Music
            </LinkButton>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
