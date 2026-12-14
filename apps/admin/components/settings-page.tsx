"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowsClockwiseIcon,
  BroadcastIcon,
  CheckCircleIcon,
  CloudArrowUpIcon,
  CloudCheckIcon,
  DatabaseIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  HardDrivesIcon,
  InfoIcon,
  PlugsConnectedIcon,
  TrashIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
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
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@workspace/ui/components/code-block";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldTitle,
} from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemHeader,
  ItemTitle,
} from "@workspace/ui/components/item";
import { Kbd } from "@workspace/ui/components/kbd";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Separator } from "@workspace/ui/components/separator";
import { Switch } from "@workspace/ui/components/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs";
import { cn } from "@workspace/ui/lib/utils";
import { toast } from "sonner";
import { LoadingScreen } from "@/components/loading-screen";
import { IndexedFolders } from "@/components/indexed-folders";
import { DownloadSettingsCard } from "@/components/download-settings";
import { MireluneLogo } from "@/components/mirelune-logo";
import { useRealtime } from "@/components/realtime-provider";

interface StorageConfigDto {
  enabled: boolean;
  configured: boolean;
  active: boolean;
  provider_name: string;
  endpoint_url: string;
  region: string;
  bucket: string;
  access_key_id: string;
  has_secret_key: boolean;
  secret_access_key_preview: string | null;
  key_prefix: string;
  force_path_style: boolean;
  public_base_url: string;
  source: string;
  updated_at: string | null;
}

interface ScanJobSummary {
  id?: string;
  job_id?: string;
  status: string;
  drives_scanned?: string[];
  files_found: number;
  tracks_indexed: number;
  errors_skipped: number;
  error_message?: string | null;
}

interface TestResultDto {
  ok: boolean;
  bucket?: string;
  endpoint_url?: string;
  region?: string;
  key_prefix?: string;
  sample_object_count?: number;
  latency_ms?: number;
  error?: string;
}

type SettingsTabKey = "indexing" | "folders" | "s3" | "downloads" | "realtime";

const PROVIDER_PRESETS = [
  {
    id: "r2",
    label: "Cloudflare R2",
    provider_name: "Cloudflare R2",
    region: "auto",
    force_path_style: false,
  },
  {
    id: "s3",
    label: "AWS S3",
    provider_name: "AWS S3",
    region: "us-east-1",
    force_path_style: false,
  },
  {
    id: "minio",
    label: "MinIO",
    provider_name: "MinIO",
    region: "us-east-1",
    force_path_style: true,
  },
  {
    id: "custom",
    label: "Custom S3",
    provider_name: "S3 Compatible",
    region: "auto",
    force_path_style: false,
  },
] as const;

function normalizeTab(value?: string | null): SettingsTabKey {
  if (value === "folders" || value === "s3" || value === "downloads" || value === "realtime") return value;
  return "indexing";
}

export function SettingsPage({ initialTab = "indexing" }: { initialTab?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = normalizeTab(searchParams.get("tab") ?? initialTab);

  const {
    status: wsStatus,
    wsUrl,
    presence,
    events,
    subscribe,
    reconnectNow,
  } = useRealtime();

  const [loading, setLoading] = useState(true);
  const [trackTotal, setTrackTotal] = useState<number>(0);
  const [s3TrackTotal, setS3TrackTotal] = useState<number>(0);
  const [latestJob, setLatestJob] = useState<ScanJobSummary | null>(null);

  // Purge & re-index state
  const [purgeScope, setPurgeScope] = useState<"all" | "local" | "s3">("all");
  const [clearScanJobs, setClearScanJobs] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeNotice, setPurgeNotice] = useState<string | null>(null);

  // S3 / R2 settings state
  const [s3Meta, setS3Meta] = useState<StorageConfigDto | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [providerName, setProviderName] = useState("Cloudflare R2");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [region, setRegion] = useState("auto");
  const [bucket, setBucket] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [keyPrefix, setKeyPrefix] = useState("music/");
  const [forcePathStyle, setForcePathStyle] = useState(false);
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [savingS3, setSavingS3] = useState(false);
  const [testingS3, setTestingS3] = useState(false);
  const [scanningS3, setScanningS3] = useState(false);
  const [testResult, setTestResult] = useState<TestResultDto | null>(null);

  const loadSettingsState = useCallback(async () => {
    try {
      const [storageRes, scansRes, allTracksRes, s3TracksRes] = await Promise.all([
        fetch("/api/backend/api/settings/storage", { cache: "no-store" }),
        fetch("/api/backend/api/scans?limit=1", { cache: "no-store" }),
        fetch("/api/backend/api/tracks?limit=1", { cache: "no-store" }),
        fetch("/api/backend/api/tracks?backend=s3&limit=1", { cache: "no-store" }),
      ]);

      if (storageRes.ok) {
        const body = (await storageRes.json()) as { storage: StorageConfigDto };
        const cfg = body.storage;
        setS3Meta(cfg);
        setEnabled(cfg.enabled);
        setProviderName(cfg.provider_name || "Cloudflare R2");
        setEndpointUrl(cfg.endpoint_url || "");
        setRegion(cfg.region || "auto");
        setBucket(cfg.bucket || "");
        setAccessKeyId(cfg.access_key_id || "");
        setKeyPrefix(cfg.key_prefix || "music/");
        setForcePathStyle(Boolean(cfg.force_path_style));
        setPublicBaseUrl(cfg.public_base_url || "");
      }

      if (scansRes.ok) {
        const scanData = (await scansRes.json()) as { jobs?: ScanJobSummary[] };
        setLatestJob(scanData.jobs?.[0] ?? null);
      }

      if (allTracksRes.ok) {
        const t = (await allTracksRes.json()) as { total?: number };
        setTrackTotal(t.total ?? 0);
      }

      if (s3TracksRes.ok) {
        const st = (await s3TracksRes.json()) as { total?: number };
        setS3TrackTotal(st.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadSettingsState();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadSettingsState]);

  useEffect(() => {
    return subscribe((ev) => {
      if (ev.type === "scan.progress" || ev.type === "scan.status") {
        const jobData = ev.data as unknown as ScanJobSummary;
        if (jobData && typeof jobData.status === "string") {
          setLatestJob(jobData);
        }
      }
      if (
        ev.type === "tracks.updated" ||
        ev.type === "tracks.purged" ||
        ev.type === "upload.completed" ||
        ev.type === "tracks.db_changed"
      ) {
        void Promise.all([
          fetch("/api/backend/api/tracks?limit=1", { cache: "no-store" }),
          fetch("/api/backend/api/tracks?backend=s3&limit=1", { cache: "no-store" }),
        ]).then(async ([allRes, s3Res]) => {
          if (allRes.ok) {
            const d = (await allRes.json()) as { total?: number };
            setTrackTotal(d.total ?? 0);
          }
          if (s3Res.ok) {
            const sd = (await s3Res.json()) as { total?: number };
            setS3TrackTotal(sd.total ?? 0);
          }
        });
      }
      if (ev.type === "s3.updated" && ev.data && typeof ev.data.bucket === "string") {
        setS3Meta(ev.data as unknown as StorageConfigDto);
      }
    });
  }, [subscribe]);

  async function runPurge(reindex: boolean) {
    setPurging(true);
    setPurgeNotice(null);
    try {
      const res = await fetch("/api/backend/api/tracks/purge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          scope: purgeScope,
          clear_scan_jobs: clearScanJobs,
          reindex,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        deleted_tracks?: number;
        cleared_jobs?: number;
        job?: ScanJobSummary | null;
        detail?: string;
      } | null;

      if (!res.ok) {
        const msg = data?.detail || `Purge request failed (${res.status})`;
        setPurgeNotice(msg);
        toast.error(msg);
        return;
      }

      if (data?.job) {
        setLatestJob(data.job);
      }
      const message = reindex
        ? `Purged ${data?.deleted_tracks ?? 0} indexed track(s) and queued fresh re-index.`
        : `Purged ${data?.deleted_tracks ?? 0} indexed track(s).`;
      setPurgeNotice(message);
      toast.success(message);
      await loadSettingsState();
    } finally {
      setPurging(false);
    }
  }

  async function handleSaveS3(e: React.FormEvent) {
    e.preventDefault();
    setSavingS3(true);
    try {
      const res = await fetch("/api/backend/api/settings/storage", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled,
          provider_name: providerName,
          endpoint_url: endpointUrl || null,
          region: region || "auto",
          bucket: bucket || null,
          access_key_id: accessKeyId || null,
          secret_access_key: secretAccessKey || null,
          clear_secret: clearSecret,
          key_prefix: keyPrefix || "music/",
          force_path_style: forcePathStyle,
          public_base_url: publicBaseUrl || null,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        storage?: StorageConfigDto;
        detail?: string;
      } | null;
      if (!res.ok || !data?.storage) {
        toast.error(data?.detail || "Failed to save S3 settings");
        return;
      }
      setS3Meta(data.storage);
      setSecretAccessKey("");
      setClearSecret(false);
      toast.success("S3 / R2 secondary storage settings saved");
    } finally {
      setSavingS3(false);
    }
  }

  async function handleTestS3() {
    setTestingS3(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/backend/api/settings/storage/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider_name: providerName,
          endpoint_url: endpointUrl,
          region: region || "auto",
          bucket,
          access_key_id: accessKeyId,
          secret_access_key: secretAccessKey || null,
          key_prefix: keyPrefix || "music/",
          force_path_style: forcePathStyle,
        }),
      });
      const result = (await res.json()) as TestResultDto;
      setTestResult(result);
      if (result.ok) {
        toast.success(`Connected to bucket '${result.bucket}' (${result.latency_ms} ms)`);
      } else {
        toast.error(result.error || "S3 connection test failed");
      }
    } finally {
      setTestingS3(false);
    }
  }

  async function handleScanS3Only() {
    setScanningS3(true);
    try {
      const res = await fetch("/api/backend/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          drive_paths: ["s3"],
          include_system: false,
          include_s3: true,
        }),
      });
      if (!res.ok) {
        toast.error(`S3 scan request failed (${res.status})`);
        return;
      }
      const data = (await res.json()) as { job?: ScanJobSummary };
      if (data.job) {
        setLatestJob(data.job);
      }
      toast.success("Queued S3 / R2 bucket index scan");
    } finally {
      setScanningS3(false);
    }
  }

  if (loading) {
    return <LoadingScreen label="Loading Mirelune settings..." />;
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-foreground">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3.5">
          <MireluneLogo size="lg" className="hidden sm:inline-flex" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              System Configuration
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Server, S3 Storage &amp; Sync Settings
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage indexed folders, rebuild the library, connect cloud storage, and monitor sync.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LinkButton href="/dashboard/upload" size="sm">
            <CloudArrowUpIcon />
            Upload songs
          </LinkButton>
          <Badge variant={s3Meta?.active ? "default" : "secondary"} className="gap-1.5">
            <CloudCheckIcon />
            {s3Meta?.active ? `${s3Meta.provider_name}: ${s3Meta.bucket}` : "S3 Inactive"}
          </Badge>
          <Badge variant={wsStatus === "connected" ? "outline" : "secondary"} className="gap-1.5">
            <BroadcastIcon className={wsStatus === "connected" ? "text-primary" : undefined} />
            WS {wsStatus}
          </Badge>
        </div>
      </header>

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => {
          const next = normalizeTab(String(key));
          router.replace(`/dashboard/settings?tab=${next}`, { scroll: false });
        }}
        className="gap-5"
      >
        <TabsList className="justify-start">
          <TabsTrigger id="indexing">
            <DatabaseIcon />
            Purge &amp; Re-Index
          </TabsTrigger>
          <TabsTrigger id="folders">
            <FolderOpenIcon />
            Folders
          </TabsTrigger>
          <TabsTrigger id="s3">
            <CloudArrowUpIcon />
            S3 / R2 Storage
          </TabsTrigger>
          <TabsTrigger id="downloads">
            <DownloadSimpleIcon />
            Music downloader
          </TabsTrigger>
          <TabsTrigger id="realtime">
            <PlugsConnectedIcon />
            Realtime WebSocket
          </TabsTrigger>
        </TabsList>

        <TabsContent id="downloads">
          <DownloadSettingsCard />
        </TabsContent>

        <TabsContent id="folders">
          <IndexedFolders />
        </TabsContent>

        <TabsContent id="indexing" className="flex flex-col gap-6">
          <section className="grid gap-4 sm:grid-cols-3">
            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm text-muted-foreground">
                  Visible Tracks
                </CardTitle>
                <CardAction>
                  <DatabaseIcon className="size-4 text-primary" />
                </CardAction>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {trackTotal.toLocaleString()}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm text-muted-foreground">
                  Visible Local Tracks
                </CardTitle>
                <CardAction>
                  <HardDrivesIcon className="size-4 text-muted-foreground" />
                </CardAction>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {Math.max(0, trackTotal - s3TrackTotal).toLocaleString()}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm text-muted-foreground">
                  Visible S3 / R2 Tracks
                </CardTitle>
                <CardAction>
                  <CloudCheckIcon className="size-4 text-primary" />
                </CardAction>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {s3TrackTotal.toLocaleString()}
                </p>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ArrowsClockwiseIcon className="text-primary" />
                Purge &amp; Re-Index Library
              </CardTitle>
              <CardDescription>
                Clear stale metadata records from PostgreSQL and Redis and rebuild your music index
                from scratch.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-6">
              <Alert>
                <InfoIcon className="text-primary" />
                <AlertTitle>Audio files on disk and S3/R2 are never deleted</AlertTitle>
                <AlertDescription>
                  Purging removes only indexed database rows and Redis scan progress snapshots so
                  moved, deleted, or re-tagged songs are cleanly re-discovered.
                </AlertDescription>
              </Alert>

              {purgeNotice ? (
                <Alert>
                  <CheckCircleIcon className="text-primary" />
                  <AlertTitle>Index Updated</AlertTitle>
                  <AlertDescription>{purgeNotice}</AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel id="purge-scope-label">Purge Scope</FieldLabel>
                  <Select
                    aria-labelledby="purge-scope-label"
                    aria-describedby="purge-scope-desc"
                    selectedKey={purgeScope}
                    onSelectionChange={(key) => {
                      if (key != null) {
                        setPurgeScope(String(key) as "all" | "local" | "s3");
                      }
                    }}
                    className="w-full"
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem id="all">
                        All Indexed Tracks (Local Drives + S3/R2)
                      </SelectItem>
                      <SelectItem id="local">
                        Local Physical Drives &amp; /storage Only
                      </SelectItem>
                      <SelectItem id="s3">S3 / R2 Secondary Storage Only</SelectItem>
                    </SelectContent>
                  </Select>
                  <FieldDescription id="purge-scope-desc">
                    Choose whether to reset everything or only one storage tier.
                  </FieldDescription>
                </Field>

                <FieldLabel htmlFor="clear-scan-jobs">
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>Reset scan job history &amp; Redis cache</FieldTitle>
                      <FieldDescription>
                        Clears past scan job logs while keeping user accounts and S3 credentials
                        intact.
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="clear-scan-jobs"
                      isSelected={clearScanJobs}
                      onChange={setClearScanJobs}
                    />
                  </Field>
                </FieldLabel>
              </FieldGroup>

              {latestJob ? (
                <Item variant="muted" size="sm">
                  <ItemContent>
                    <ItemHeader>
                      <ItemTitle>
                        Latest Worker Job
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {(latestJob.id || latestJob.job_id || "").slice(0, 8)}
                        </Badge>
                      </ItemTitle>
                      <Badge
                        variant={
                          latestJob.status === "completed"
                            ? "default"
                            : latestJob.status === "failed"
                              ? "destructive"
                              : "secondary"
                        }
                        className="uppercase"
                      >
                        {latestJob.status}
                      </Badge>
                    </ItemHeader>
                    <ItemDescription className="tabular-nums">
                      Found {latestJob.files_found} &middot; Indexed {latestJob.tracks_indexed}{" "}
                      &middot; Skipped {latestJob.errors_skipped}
                      {latestJob.error_message ? ` — ${latestJob.error_message}` : ""}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              ) : null}

              <Separator />

              <div className="flex flex-wrap items-center gap-3">
                <AlertDialogTrigger>
                  <Button type="button" isDisabled={purging}>
                    <ArrowsClockwiseIcon className={purging ? "animate-spin" : undefined} />
                    {purging ? "Working..." : "Purge & Re-Index Now"}
                  </Button>
                  <AlertDialog>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        Purge &amp; Re-Index ({purgeScope.toUpperCase()})?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        This will remove matching rows from the PostgreSQL tracks index
                        {clearScanJobs ? " and clear past scan job records" : ""}, then immediately
                        dispatch the Dramatiq worker to re-scan your library. Audio files themselves
                        remain untouched.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onPress={() => void runPurge(true)}>
                        Purge &amp; Re-Index
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialog>
                </AlertDialogTrigger>

                <AlertDialogTrigger>
                  <Button type="button" variant="outline" isDisabled={purging}>
                    <TrashIcon />
                    Purge Index Only
                  </Button>
                  <AlertDialog>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Purge Index Without Re-Scanning?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This clears indexed track records for scope{" "}
                        <strong>{purgeScope}</strong> without starting a scan right away. You can
                        trigger a scan manually later.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onPress={() => void runPurge(false)}
                      >
                        Purge Only
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialog>
                </AlertDialogTrigger>

                <LinkButton href="/dashboard" variant="ghost" size="sm">
                  <HardDrivesIcon />
                  Open Scanner &amp; Drives
                </LinkButton>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent id="s3" className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <CloudArrowUpIcon className="text-primary" />
                S3 / Cloudflare R2 Secondary Storage
              </CardTitle>
              <CardDescription>
                Upload songs from Admin or Mobile, scan existing bucket audio, and stream with HTTP
                byte-range seeking through FastAPI.
              </CardDescription>
              {s3Meta?.active ? (
                <CardAction>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isDisabled={scanningS3}
                    onPress={() => void handleScanS3Only()}
                  >
                    <ArrowsClockwiseIcon className={scanningS3 ? "animate-spin" : undefined} />
                    Scan S3 Bucket
                  </Button>
                </CardAction>
              ) : null}
            </CardHeader>

            <CardContent className="flex flex-col gap-6">
              <FieldLabel htmlFor="s3-enabled">
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle>Enable S3 / R2 Secondary Storage</FieldTitle>
                    <FieldDescription>
                      Allows song uploads to cloud object storage and includes the bucket in
                      background scans and playback.
                    </FieldDescription>
                  </FieldContent>
                  <Switch id="s3-enabled" isSelected={enabled} onChange={setEnabled} />
                </Field>
              </FieldLabel>

              <Item variant="muted" size="sm">
                <ItemContent>
                  <ItemTitle>Quick Provider Presets</ItemTitle>
                  <ItemDescription>
                    Pre-fill recommended region and addressing defaults for your provider.
                  </ItemDescription>
                </ItemContent>
                <ItemActions className="flex-wrap">
                  {PROVIDER_PRESETS.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      size="xs"
                      variant={providerName === preset.provider_name ? "default" : "outline"}
                      onPress={() => {
                        setProviderName(preset.provider_name);
                        setRegion(preset.region);
                        setForcePathStyle(preset.force_path_style);
                      }}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </ItemActions>
              </Item>

              {testResult ? (
                <Alert variant={testResult.ok ? "default" : "destructive"}>
                  {testResult.ok ? (
                    <CheckCircleIcon className="text-primary" />
                  ) : (
                    <XCircleIcon />
                  )}
                  <AlertTitle>
                    {testResult.ok
                      ? `Bucket '${testResult.bucket}' reachable (${testResult.latency_ms} ms)`
                      : "S3 Connection Test Failed"}
                  </AlertTitle>
                  <AlertDescription>
                    {testResult.ok
                      ? `Endpoint: ${testResult.endpoint_url} · Region: ${testResult.region} · Prefix sample objects: ${testResult.sample_object_count}`
                      : testResult.error}
                  </AlertDescription>
                </Alert>
              ) : null}

              <form onSubmit={handleSaveS3} className="flex flex-col gap-6">
                <FieldSet>
                  <FieldGroup className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="s3-provider">Provider Label</FieldLabel>
                      <Input
                        id="s3-provider"
                        type="text"
                        value={providerName}
                        onChange={(e) => setProviderName(e.target.value)}
                        placeholder="Cloudflare R2"
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-bucket">Bucket Name</FieldLabel>
                      <Input
                        id="s3-bucket"
                        type="text"
                        value={bucket}
                        onChange={(e) => setBucket(e.target.value)}
                        placeholder="mirelune-music"
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-endpoint">
                        Endpoint URL{" "}
                        <span className="font-normal text-muted-foreground">
                          (Required for R2 / MinIO)
                        </span>
                      </FieldLabel>
                      <Input
                        id="s3-endpoint"
                        type="url"
                        value={endpointUrl}
                        onChange={(e) => setEndpointUrl(e.target.value)}
                        placeholder="https://<account_id>.r2.cloudflarestorage.com"
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-region">Region</FieldLabel>
                      <Input
                        id="s3-region"
                        type="text"
                        value={region}
                        onChange={(e) => setRegion(e.target.value)}
                        placeholder="auto"
                      />
                      <FieldDescription>
                        Use <Kbd>auto</Kbd> for Cloudflare R2, or <Kbd>us-east-1</Kbd> for AWS S3.
                      </FieldDescription>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-access-key">Access Key ID</FieldLabel>
                      <Input
                        id="s3-access-key"
                        type="text"
                        autoComplete="off"
                        value={accessKeyId}
                        onChange={(e) => setAccessKeyId(e.target.value)}
                        placeholder="R2 / S3 Access Key ID"
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-secret-key">
                        Secret Access Key
                        {s3Meta?.has_secret_key ? (
                          <Badge variant="outline" className="ml-1 font-mono text-[10px]">
                            Saved {s3Meta.secret_access_key_preview}
                          </Badge>
                        ) : null}
                      </FieldLabel>
                      <Input
                        id="s3-secret-key"
                        type="password"
                        autoComplete="new-password"
                        value={secretAccessKey}
                        onChange={(e) => {
                          setSecretAccessKey(e.target.value);
                          if (e.target.value) setClearSecret(false);
                        }}
                        placeholder={
                          s3Meta?.has_secret_key
                            ? "Leave blank to keep existing encrypted key"
                            : "Enter Secret Access Key"
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-prefix">Object Key Prefix</FieldLabel>
                      <Input
                        id="s3-prefix"
                        type="text"
                        value={keyPrefix}
                        onChange={(e) => setKeyPrefix(e.target.value)}
                        placeholder="music/"
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="s3-public-url">
                        Public CDN / Custom Domain{" "}
                        <span className="font-normal text-muted-foreground">(Optional)</span>
                      </FieldLabel>
                      <Input
                        id="s3-public-url"
                        type="url"
                        value={publicBaseUrl}
                        onChange={(e) => setPublicBaseUrl(e.target.value)}
                        placeholder="https://cdn.example.com"
                      />
                    </Field>
                  </FieldGroup>
                </FieldSet>

                <FieldGroup className="gap-3">
                  <FieldLabel htmlFor="s3-path-style">
                    <Field orientation="horizontal">
                      <FieldContent>
                        <FieldTitle>Force path-style addressing</FieldTitle>
                        <FieldDescription>
                          Enable this for MinIO and self-hosted S3 clones that do not support
                          virtual-hosted bucket subdomains.
                        </FieldDescription>
                      </FieldContent>
                      <Switch
                        id="s3-path-style"
                        isSelected={forcePathStyle}
                        onChange={setForcePathStyle}
                      />
                    </Field>
                  </FieldLabel>

                  {s3Meta?.has_secret_key ? (
                    <FieldLabel htmlFor="s3-clear-secret">
                      <Field orientation="horizontal">
                        <FieldContent>
                          <FieldTitle>Clear saved secret key</FieldTitle>
                          <FieldDescription>
                            Remove the currently encrypted secret access key when saving settings.
                          </FieldDescription>
                        </FieldContent>
                        <Switch
                          id="s3-clear-secret"
                          isSelected={clearSecret}
                          onChange={setClearSecret}
                        />
                      </Field>
                    </FieldLabel>
                  ) : null}
                </FieldGroup>

                <Separator />

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button type="submit" isDisabled={savingS3}>
                    <CloudCheckIcon />
                    {savingS3 ? "Saving..." : "Save S3 Settings"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    isDisabled={testingS3}
                    onPress={() => void handleTestS3()}
                  >
                    <PlugsConnectedIcon className={testingS3 ? "animate-spin" : undefined} />
                    {testingS3 ? "Testing..." : "Test Connection"}
                  </Button>
                  <LinkButton href="/dashboard/music" variant="ghost" size="sm">
                    Upload Songs in Music Library &rarr;
                  </LinkButton>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent id="realtime" className="flex flex-col gap-6">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm">Admin WebSocket</CardTitle>
                <CardAction>
                  <span
                    className={cn(
                      "inline-block size-2.5 rounded-full",
                      wsStatus === "connected" ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                </CardAction>
              </CardHeader>
              <CardContent className="min-w-0">
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {wsStatus} &middot; {wsUrl || "initializing"}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm">Redis Pub/Sub</CardTitle>
                <CardAction>
                  <span
                    className={cn(
                      "inline-block size-2.5 rounded-full",
                      presence?.redis_pubsub_connected
                        ? "bg-primary"
                        : "bg-muted-foreground/40",
                    )}
                  />
                </CardAction>
              </CardHeader>
              <CardContent className="min-w-0">
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {presence?.redis_pubsub_connected
                    ? "Subscribed (mirelune:events)"
                    : "Disconnected"}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm">Postgres LISTEN</CardTitle>
                <CardAction>
                  <span
                    className={cn(
                      "inline-block size-2.5 rounded-full",
                      presence?.postgres_listen_connected
                        ? "bg-primary"
                        : "bg-muted-foreground/40",
                    )}
                  />
                </CardAction>
              </CardHeader>
              <CardContent className="min-w-0">
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {presence?.postgres_listen_connected
                    ? `Active${presence.user_trigger_attached ? " (+users)" : ""}`
                    : "Disconnected"}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle className="text-sm">Connected Clients</CardTitle>
                <CardAction>
                  <Badge variant="outline" className="font-mono">
                    {presence?.websocket_clients ?? 0}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="min-w-0">
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {presence?.clients_by_type &&
                  Object.keys(presence.clients_by_type).length > 0
                    ? Object.entries(presence.clients_by_type)
                        .map(([k, v]) => `${k}:${v}`)
                        .join(" · ")
                    : "No active sockets"}
                </p>
              </CardContent>
            </Card>
          </section>

          {presence?.clients && presence.clients.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Active WebSocket Sessions</CardTitle>
                <CardDescription>
                  Admin and mobile clients currently synced to FastAPI.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ItemGroup>
                  {presence.clients.map((client) => (
                    <Item key={client.id} variant="muted" size="xs">
                      <ItemContent>
                        <ItemTitle>
                          <Badge variant="outline" className="font-mono text-[10px] uppercase">
                            {client.client_type}
                          </Badge>
                          <span className="font-mono text-xs">{client.id}</span>
                        </ItemTitle>
                        <ItemDescription className="font-mono text-xs">
                          {client.remote} &middot; Connected{" "}
                          {new Date(client.connected_at).toLocaleTimeString()}
                        </ItemDescription>
                      </ItemContent>
                    </Item>
                  ))}
                </ItemGroup>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <BroadcastIcon className="text-primary" />
                Live Realtime Event Stream
              </CardTitle>
              <CardDescription>
                Powered by native FastAPI WebSockets (PartySocket), Redis Pub/Sub, and PostgreSQL
                LISTEN/NOTIFY.
              </CardDescription>
              <CardAction>
                <Button type="button" variant="outline" size="sm" onPress={reconnectNow}>
                  <ArrowsClockwiseIcon />
                  Reconnect Socket
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {wsStatus !== "connected" ? (
                <Alert>
                  <WarningIcon className="text-primary" />
                  <AlertTitle>WebSocket currently {wsStatus}</AlertTitle>
                  <AlertDescription>
                    Ensure FastAPI (:38468) is running and reachable from your browser.
                  </AlertDescription>
                </Alert>
              ) : null}

              {events.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <BroadcastIcon />
                    </EmptyMedia>
                    <EmptyTitle>Waiting for realtime events</EmptyTitle>
                    <EmptyDescription>
                      Scan jobs, S3 uploads, purge actions, and database updates across Admin,
                      FastAPI, Worker, Mobile, and Postgres appear here live.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ScrollArea className="h-96 pr-2">
                  <ItemGroup>
                    {events.map((ev) => {
                      const jsonText = JSON.stringify(ev.data, null, 2);
                      return (
                        <Item key={`${ev.id}-${ev.ts}`} variant="outline" size="sm">
                          <ItemContent className="min-w-0">
                            <ItemHeader>
                              <ItemTitle>
                                <Badge variant="default" className="font-mono text-[10px]">
                                  {ev.type}
                                </Badge>
                                <Badge
                                  variant="secondary"
                                  className="font-mono text-[10px] uppercase"
                                >
                                  {ev.source}
                                </Badge>
                              </ItemTitle>
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {new Date(ev.ts).toLocaleTimeString()}
                              </span>
                            </ItemHeader>
                            <CodeBlock size="sm" className="mt-2">
                              <CodeBlockHeader>
                                <CodeBlockTitle>Payload</CodeBlockTitle>
                                <CodeBlockActions>
                                  <CodeBlockCopyButton value={jsonText} />
                                </CodeBlockActions>
                              </CodeBlockHeader>
                              <CodeBlockContent>{jsonText}</CodeBlockContent>
                            </CodeBlock>
                          </ItemContent>
                        </Item>
                      );
                    })}
                  </ItemGroup>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
