"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowsClockwiseIcon,
  ArrowsDownUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CloudArrowUpIcon,
  CloudIcon,
  CopyIcon,
  GearSixIcon,
  HardDrivesIcon,
  MagnifyingGlassIcon,
  MusicNotesIcon,
  PlayIcon,
  ShieldCheckIcon,
  SkipBackIcon,
  SkipForwardIcon,
  TrashIcon,
  WarningIcon,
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
import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import { Field, FieldDescription, FieldLabel } from "@workspace/ui/components/field";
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
import { toast } from "sonner";
import { LoadingScreen } from "@/components/loading-screen";
import { MireluneLogo } from "@/components/mirelune-logo";
import { useRealtime } from "@/components/realtime-provider";

interface DriveItem {
  key: string;
  label: string;
  mount_path: string;
  kind: string;
  readable: boolean;
}

interface TrackItem {
  id: number;
  file_path: string;
  storage_backend?: string;
  drive_key: string;
  s3_bucket?: string | null;
  s3_key?: string | null;
  file_name: string;
  extension: string;
  size_bytes: number;
  title: string;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  genre: string | null;
  track_number: number | null;
  duration_seconds: number | null;
  bitrate: number | null;
  sample_rate: number | null;
}

interface StorageStatusSummary {
  enabled: boolean;
  configured: boolean;
  active: boolean;
  provider_name: string;
  bucket: string;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index >= 2 ? 1 : 0)} ${units[index]}`;
}

function formatDuration(seconds: number | null): string {
  if (seconds == null || Number.isNaN(seconds)) return "--:--";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function MusicLibrary() {
  const router = useRouter();
  const { subscribe } = useRealtime();
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [formats, setFormats] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [backendOffline, setBackendOffline] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatusSummary | null>(null);

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [driveFilter, setDriveFilter] = useState("");
  const [backendFilter, setBackendFilter] = useState("");
  const [extFilter, setExtFilter] = useState("");
  const [sortBy, setSortBy] = useState("title");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [pageSize, setPageSize] = useState(25);
  const [pageIndex, setPageIndex] = useState(0);
  const [activeTrack, setActiveTrack] = useState<TrackItem | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deletingTrackId, setDeletingTrackId] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput);
      setPageIndex(0);
    }, 220);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const loadLibrary = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(pageIndex * pageSize),
        sort: sortBy,
        order: sortOrder,
      });
      if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
      if (driveFilter) params.set("drive", driveFilter);
      if (backendFilter) params.set("backend", backendFilter);
      if (extFilter) params.set("ext", extFilter);

      const [drivesRes, tracksRes, storageRes] = await Promise.all([
        fetch("/api/backend/api/drives", { cache: "no-store" }),
        fetch(`/api/backend/api/tracks?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/backend/api/settings/storage", { cache: "no-store" }),
      ]);

      if (drivesRes.status === 401 || tracksRes.status === 401) {
        router.push("/login");
        return;
      }

      if (!tracksRes.ok) {
        setBackendOffline(true);
        return;
      }

      setBackendOffline(false);
      if (drivesRes.ok) {
        const d = (await drivesRes.json()) as { drives?: DriveItem[] };
        setDrives(d.drives ?? []);
      }

      if (storageRes.ok) {
        const s = (await storageRes.json()) as { storage?: StorageStatusSummary };
        setStorageStatus(s.storage ?? null);
      }

      const data = (await tracksRes.json()) as {
        total?: number;
        formats?: string[];
        tracks?: TrackItem[];
      };
      setTotal(data.total ?? 0);
      setFormats(data.formats ?? []);
      setTracks(data.tracks ?? []);
    } catch {
      setBackendOffline(true);
    } finally {
      setLoading(false);
    }
  }, [
    backendFilter,
    debouncedQuery,
    driveFilter,
    extFilter,
    pageIndex,
    pageSize,
    router,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadLibrary();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadLibrary]);

  useEffect(() => {
    return subscribe((ev) => {
      if (
        ev.type === "tracks.updated" ||
        ev.type === "tracks.purged" ||
        ev.type === "tracks.db_changed" ||
        ev.type === "upload.completed" ||
        ev.type === "s3.updated" ||
        (ev.type === "scan.status" && ev.data?.status === "completed")
      ) {
        void loadLibrary();
      }
    });
  }, [loadLibrary, subscribe]);

  async function handleUploadToS3(e: React.FormEvent) {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      for (const file of selectedFiles) {
        formData.append("files", file, file.name);
      }

      const result = await new Promise<{
        ok?: boolean;
        uploaded?: TrackItem[];
        errors?: Array<{ file_name: string; error: string }>;
        detail?: string;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/backend/api/tracks/upload");
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || "{}") as {
              ok?: boolean;
              uploaded?: TrackItem[];
              errors?: Array<{ file_name: string; error: string }>;
              detail?: string;
            };
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.detail || `Upload failed (${xhr.status})`));
            }
          } catch {
            reject(new Error(`Upload failed (${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error while uploading audio"));
        xhr.send(formData);
      });

      const uploadedCount = result.uploaded?.length ?? 0;
      const errorCount = result.errors?.length ?? 0;
      if (uploadedCount > 0) {
        toast.success(`Uploaded ${uploadedCount} song(s) to ${storageStatus?.provider_name || "S3"}`);
      }
      if (errorCount > 0) {
        toast.error(
          result.errors?.map((err) => `${err.file_name}: ${err.error}`).join("; ") ||
            "Some files failed to upload",
        );
      }
      if (uploadedCount > 0 && errorCount === 0) {
        setSelectedFiles([]);
        setUploadOpen(false);
      }
      await loadLibrary();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  }

  async function handleDeleteTrack(track: TrackItem, deleteFromS3: boolean) {
    setDeletingTrackId(track.id);
    try {
      const res = await fetch(
        `/api/backend/api/tracks/${track.id}?delete_from_s3=${deleteFromS3 ? "true" : "false"}`,
        { method: "DELETE" },
      );
      const body = (await res.json().catch(() => null)) as { detail?: string } | null;
      if (!res.ok) {
        toast.error(body?.detail || `Failed to remove track (${res.status})`);
        return;
      }
      if (activeTrack?.id === track.id) {
        setActiveTrack(null);
      }
      toast.success(
        deleteFromS3
          ? `Deleted '${track.title}' from S3 bucket and index`
          : `Removed '${track.title}' from library index`,
      );
      await loadLibrary();
    } finally {
      setDeletingTrackId(null);
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : pageIndex * pageSize + 1;
  const rangeEnd = Math.min(total, (pageIndex + 1) * pageSize);

  const activeIdx = activeTrack
    ? tracks.findIndex((t) => t.id === activeTrack.id)
    : -1;

  function handleStepTrack(delta: -1 | 1) {
    if (tracks.length === 0) return;
    if (activeIdx === -1) {
      setActiveTrack(tracks[0] ?? null);
      return;
    }
    const nextIdx = (activeIdx + delta + tracks.length) % tracks.length;
    setActiveTrack(tracks[nextIdx] ?? null);
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-foreground">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3.5">
          <MireluneLogo size="lg" className="hidden sm:inline-flex" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              Music Catalog
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Indexed Music Library
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Browse and stream audio indexed across your connected drives. Windows, Programs, and
              Linux OS folders are automatically excluded during scans.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DialogTrigger isOpen={uploadOpen} onOpenChange={setUploadOpen}>
            <Button type="button" size="sm" isDisabled={backendOffline}>
              <CloudArrowUpIcon />
              Upload to S3
            </Button>
            <Dialog>
              <DialogHeader>
                <DialogTitle>Upload Songs to S3 / R2</DialogTitle>
                <DialogDescription>
                  Upload audio files directly to your configured secondary object storage and index
                  their metadata in real time.
                </DialogDescription>
              </DialogHeader>

              {!storageStatus?.active ? (
                <div className="flex flex-col gap-4">
                  <Alert>
                    <WarningIcon className="text-primary" />
                    <AlertTitle>S3 / R2 Secondary Storage is not active</AlertTitle>
                    <AlertDescription>
                      Enable and configure your Cloudflare R2 or S3 bucket in Settings before
                      uploading songs.
                    </AlertDescription>
                  </Alert>
                  <DialogFooter>
                    <DialogClose>Close</DialogClose>
                    <Link
                      href="/dashboard/settings?tab=s3"
                      className={buttonVariants({ size: "sm" })}
                    >
                      <GearSixIcon />
                      Configure S3 / R2
                    </Link>
                  </DialogFooter>
                </div>
              ) : (
                <form onSubmit={handleUploadToS3} className="flex flex-col gap-4">
                  <Field>
                    <FieldLabel htmlFor="s3-upload-files">
                      Audio Files ({storageStatus.provider_name}: {storageStatus.bucket})
                    </FieldLabel>
                    <Input
                      id="s3-upload-files"
                      type="file"
                      multiple
                      accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.wma,.alac,.aiff"
                      onChange={(e) => {
                        const list = Array.from(e.target.files ?? []);
                        setSelectedFiles(list);
                      }}
                    />
                    <FieldDescription>
                      Supported: MP3, FLAC, WAV, M4A, AAC, OGG, OPUS, WMA, ALAC, AIFF.
                    </FieldDescription>
                  </Field>

                  {selectedFiles.length > 0 ? (
                    <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border bg-muted/40 p-3 text-xs">
                      {selectedFiles.map((file) => (
                        <div
                          key={`${file.name}-${file.size}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="truncate font-medium">{file.name}</span>
                          <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                            {formatBytes(file.size)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {uploading ? (
                    <div className="flex flex-col gap-1.5">
                      <Progress
                        value={uploadProgress}
                        aria-label="S3 upload progress"
                        className="gap-1.5"
                      />
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Uploading to FastAPI &rarr; {storageStatus.bucket} ({uploadProgress}%)
                      </p>
                    </div>
                  ) : null}

                  <DialogFooter className="pt-1">
                    <DialogClose isDisabled={uploading}>Cancel</DialogClose>
                    <Button
                      type="submit"
                      isDisabled={uploading || selectedFiles.length === 0}
                    >
                      <CloudArrowUpIcon />
                      {uploading
                        ? `Uploading (${uploadProgress}%)...`
                        : `Upload ${selectedFiles.length || ""} File${selectedFiles.length === 1 ? "" : "s"}`}
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </Dialog>
          </DialogTrigger>
          <Badge variant="outline" className="gap-1.5 px-3 py-1">
            <ShieldCheckIcon className="text-primary" />
            OS Folders Skipped
          </Badge>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <HardDrivesIcon />
            Scanner &amp; Drives
          </Link>
        </div>
      </header>

      {backendOffline ? (
        <Alert variant="destructive">
          <WarningIcon />
          <AlertTitle>FastAPI music backend unreachable</AlertTitle>
          <AlertDescription>
            Ensure the Kiri stack is running before querying tracks or streaming audio files.
          </AlertDescription>
        </Alert>
      ) : null}

      {activeTrack ? (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader className="gap-3 sm:flex sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <MireluneLogo size="md" />
              <div className="min-w-0">
                <CardTitle className="truncate text-base">
                  {activeTrack.title}
                </CardTitle>
                <CardDescription className="truncate">
                  {activeTrack.artist ?? "Unknown Artist"}
                  {activeTrack.album ? ` — ${activeTrack.album}` : ""}
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={activeTrack.storage_backend === "s3" ? "default" : "outline"}
                className="gap-1 font-mono uppercase"
              >
                {activeTrack.storage_backend === "s3" ? (
                  <CloudIcon className="size-3" />
                ) : null}
                {activeTrack.drive_key}
              </Badge>
              <Badge variant="secondary" className="font-mono uppercase">
                {activeTrack.extension.replace(".", "")}
              </Badge>
              {activeTrack.bitrate ? (
                <Badge variant="outline" className="font-mono tabular-nums">
                  {Math.round(activeTrack.bitrate / 1000)} kbps
                </Badge>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Previous track"
                onPress={() => handleStepTrack(-1)}
              >
                <SkipBackIcon />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Next track"
                onPress={() => handleStepTrack(1)}
              >
                <SkipForwardIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Copy file path"
                onPress={() => {
                  void navigator.clipboard.writeText(activeTrack.file_path);
                  toast.success("Track file path copied");
                }}
              >
                <CopyIcon />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <audio
              key={activeTrack.id}
              controls
              autoPlay
              onEnded={() => handleStepTrack(1)}
              src={`/api/backend/api/tracks/${activeTrack.id}/stream`}
              className="w-full"
            />
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {activeTrack.file_path}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="gap-4 lg:flex lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MusicNotesIcon className="text-primary" />
              All Tracks ({total.toLocaleString()})
            </CardTitle>
            <CardDescription>
              Filter by drive or format, sort metadata, and stream directly with byte-range seek.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search title, artist, album, genre..."
                className="w-60 pl-8"
              />
            </div>

            <NativeSelect
              aria-label="Filter tracks by storage backend"
              value={backendFilter}
              onChange={(e) => {
                setBackendFilter(e.target.value);
                setPageIndex(0);
              }}
            >
              <NativeSelectOption value="">All Storage</NativeSelectOption>
              <NativeSelectOption value="local">Local Drives</NativeSelectOption>
              <NativeSelectOption value="s3">S3 / R2 Cloud</NativeSelectOption>
            </NativeSelect>

            <NativeSelect
              aria-label="Filter tracks by drive"
              value={driveFilter}
              onChange={(e) => {
                setDriveFilter(e.target.value);
                setPageIndex(0);
              }}
            >
              <NativeSelectOption value="">All Drives</NativeSelectOption>
              {drives.map((d) => (
                <NativeSelectOption key={d.key} value={d.key}>
                  {d.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>

            <NativeSelect
              aria-label="Filter tracks by audio format"
              value={extFilter}
              onChange={(e) => {
                setExtFilter(e.target.value);
                setPageIndex(0);
              }}
            >
              <NativeSelectOption value="">All Formats</NativeSelectOption>
              {formats.map((fmt) => (
                <NativeSelectOption key={fmt} value={fmt}>
                  {fmt.toUpperCase()}
                </NativeSelectOption>
              ))}
            </NativeSelect>

            <NativeSelect
              aria-label="Sort tracks by"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPageIndex(0);
              }}
            >
              <NativeSelectOption value="title">Sort: Title</NativeSelectOption>
              <NativeSelectOption value="artist">Sort: Artist</NativeSelectOption>
              <NativeSelectOption value="album">Sort: Album</NativeSelectOption>
              <NativeSelectOption value="drive">Sort: Drive</NativeSelectOption>
              <NativeSelectOption value="duration">Sort: Duration</NativeSelectOption>
              <NativeSelectOption value="size">Sort: Size</NativeSelectOption>
            </NativeSelect>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onPress={() => {
                setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                setPageIndex(0);
              }}
            >
              <ArrowsDownUpIcon />
              {sortOrder === "asc" ? "Asc" : "Desc"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onPress={() => void loadLibrary()}
            >
              <ArrowsClockwiseIcon />
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {loading ? (
            <LoadingScreen label="Loading indexed music library..." />
          ) : tracks.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MusicNotesIcon />
                </EmptyMedia>
                <EmptyTitle>No indexed music found</EmptyTitle>
                <EmptyDescription>
                  No tracks match your current filter, or no drive scan has indexed audio files yet.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Link href="/dashboard" className={buttonVariants({ size: "sm" })}>
                  <HardDrivesIcon />
                  Go to Scanner &amp; Drives
                </Link>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border">
              <Table aria-label="Indexed music catalog">
                <TableHeader>
                  <TableHead id="title" isRowHeader>
                    Title
                  </TableHead>
                  <TableHead id="artist">Artist</TableHead>
                  <TableHead id="album">Album</TableHead>
                  <TableHead id="format">Format</TableHead>
                  <TableHead id="drive">Storage</TableHead>
                  <TableHead id="size">Size</TableHead>
                  <TableHead id="duration">Time</TableHead>
                  <TableHead id="actions" className="text-right">
                    Actions
                  </TableHead>
                </TableHeader>
                <TableBody>
                  {tracks.map((track) => {
                    const isPlaying = activeTrack?.id === track.id;
                    const isS3 = track.storage_backend === "s3";
                    const busyDelete = deletingTrackId === track.id;
                    return (
                      <TableRow
                        key={track.id}
                        id={String(track.id)}
                        data-state={isPlaying ? "selected" : undefined}
                      >
                        <TableCell className="max-w-[240px]">
                          <p className="truncate font-medium">{track.title}</p>
                          <p className="truncate font-mono text-[11px] text-muted-foreground">
                            {track.file_name}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-muted-foreground">
                          {track.artist ?? "Unknown"}
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-muted-foreground">
                          {track.album ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="font-mono text-[11px] uppercase">
                            {track.extension.replace(".", "")}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={isS3 ? "default" : "outline"}
                            className="gap-1 font-mono text-[11px] uppercase"
                          >
                            {isS3 ? <CloudIcon className="size-3" /> : null}
                            {track.drive_key}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                          {formatBytes(track.size_bytes)}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                          {formatDuration(track.duration_seconds)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant={isPlaying ? "default" : "outline"}
                              size="xs"
                              onPress={() => setActiveTrack(track)}
                            >
                              <PlayIcon />
                              {isPlaying ? "Playing" : "Stream"}
                            </Button>

                            <AlertDialogTrigger>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Remove ${track.title}`}
                                isDisabled={busyDelete}
                              >
                                <TrashIcon />
                              </Button>
                              <AlertDialog>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Remove Track?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {isS3
                                      ? `Remove "${track.title}" from the catalog index only, or also delete the file from S3/R2 (${track.s3_bucket})?`
                                      : `Remove "${track.title}" from the PostgreSQL catalog index? Your local file will not be deleted.`}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction
                                    variant="outline"
                                    onPress={() => void handleDeleteTrack(track, false)}
                                  >
                                    Remove from Index
                                  </AlertDialogAction>
                                  {isS3 ? (
                                    <AlertDialogAction
                                      variant="destructive"
                                      onPress={() => void handleDeleteTrack(track, true)}
                                    >
                                      Delete from S3 &amp; Index
                                    </AlertDialogAction>
                                  ) : null}
                                </AlertDialogFooter>
                              </AlertDialog>
                            </AlertDialogTrigger>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          <div className="flex flex-col gap-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p className="tabular-nums">
              Showing {rangeStart}–{rangeEnd} of {total.toLocaleString()} track(s)
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span>Per page</span>
                <NativeSelect
                  aria-label="Tracks per page"
                  size="sm"
                  value={String(pageSize)}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPageIndex(0);
                  }}
                >
                  <NativeSelectOption value="25">25</NativeSelectOption>
                  <NativeSelectOption value="50">50</NativeSelectOption>
                  <NativeSelectOption value="100">100</NativeSelectOption>
                </NativeSelect>
              </div>

              <span className="tabular-nums">
                Page {pageIndex + 1} of {pageCount}
              </span>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isDisabled={pageIndex === 0}
                  onPress={() => setPageIndex((p) => Math.max(0, p - 1))}
                >
                  <CaretLeftIcon />
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isDisabled={pageIndex + 1 >= pageCount}
                  onPress={() => setPageIndex((p) => Math.min(pageCount - 1, p + 1))}
                >
                  Next
                  <CaretRightIcon />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
