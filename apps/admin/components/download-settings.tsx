"use client";

import { useEffect, useState } from "react";
import {
  ArrowsClockwiseIcon,
  CloudIcon,
  DownloadSimpleIcon,
  HardDrivesIcon,
} from "@phosphor-icons/react";
import { Button, LinkButton } from "@workspace/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { toast } from "sonner";

interface DownloadSettings {
  destination: string;
  locations: { key: string; label: string; path: string; free_bytes: number }[];
}

function displayPath(path: string) {
  return path
    .replace(/^\/drives\/root\//, "/")
    .replace(/^\/drives\/([a-z])\//i, (_, letter: string) => `${letter.toUpperCase()}:/`);
}

export function DownloadSettingsCard() {
  const [data, setData] = useState<DownloadSettings | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/backend/api/settings/downloads", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const next: DownloadSettings = await response.json();
      setData(next);
      setSelected(next.destination);
    } catch {
      setError("Could not load server storage. Refresh to try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    return () => clearTimeout(timer);
  }, []);

  async function save() {
    if (!data || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/downloads", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destination: selected }),
      });
      if (!res.ok) {
        const body = await res.json();
        setError(body.error || "Could not save download location.");
        return;
      }
      setData({ ...data, destination: selected });
      toast.success("Download location saved");
    } catch {
      setError("Could not save download location. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <DownloadSimpleIcon className="text-primary" />
          Music downloader
        </CardTitle>
        <CardDescription>
          Choose where the server saves songs from YouTube and YouTube Music. Changes apply to new
          requests and leave existing files in place.
        </CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh locations"
            isDisabled={loading || saving}
            onPress={refresh}
          >
            <ArrowsClockwiseIcon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {loading && <p role="status">Checking storage…</p>}
        {data && (
          <>
            {!data.locations.some((item) => item.key === data.destination) && (
              <p role="alert" className="text-destructive">
                Saved location ({data.destination}) unavailable. Reconnect it or choose another.
              </p>
            )}
            <fieldset disabled={loading || saving} className="grid gap-3 md:grid-cols-2">
              <legend className="sr-only">Download location</legend>
              {data.locations.map(({ key, label, path, free_bytes }) => {
                const Icon = key === "s3" ? CloudIcon : HardDrivesIcon;
                return (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border p-4 has-checked:border-primary has-checked:bg-primary/5"
                  >
                    <Icon className="size-6 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-medium">
                        {label} {key === data.destination && "· Current"}
                      </span>
                      <span className="break-all text-xs text-muted-foreground">
                        {displayPath(path)}
                      </span>
                      {key !== "s3" && (
                        <span className="text-xs text-muted-foreground">
                          {(free_bytes / 1024 ** 3).toFixed(1)} GB free
                        </span>
                      )}
                    </span>
                    <input
                      type="radio"
                      name="destination"
                      value={key}
                      checked={key === selected}
                      onChange={() => setSelected(key)}
                      className="size-4 accent-primary"
                    />
                  </label>
                );
              })}
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <LinkButton href="/dashboard/settings?tab=s3" variant="outline">
                Configure S3 / R2
              </LinkButton>
              <Button
                isDisabled={loading || saving || selected === data.destination}
                onPress={save}
              >
                {saving ? "Saving…" : "Save location"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
