"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowsClockwiseIcon, FolderIcon, FolderOpenIcon } from "@phosphor-icons/react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle,
} from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Switch } from "@workspace/ui/components/switch";
import { toast } from "sonner";
import { useRealtime } from "@/components/realtime-provider";

interface Folder {
  path: string;
  count: number;
  enabled: boolean;
}

function displayPath(path: string) {
  return path.replace(/^\/drives\/([a-z])(?:\/|$)/i, (_, letter: string) =>
    `${letter.toUpperCase()}:/`,
  );
}

export function IndexedFolders() {
  const { subscribe } = useRealtime();
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++revision.current;
    try {
      const response = await fetch("/api/admin/folders", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (revision.current === current) {
        setFolders(data.folders);
        setError(false);
      }
    } catch {
      if (revision.current === current) setError(true);
    }
  }, []);

  useEffect(() => {
    let timer = setTimeout(refresh, 0);
    const unsubscribe = subscribe((event) => {
      if (event.type.startsWith("tracks.") || event.type === "hello") {
        clearTimeout(timer);
        timer = setTimeout(refresh, 250);
      }
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [refresh, subscribe]);

  async function toggle(path: string, enabled: boolean) {
    setPending((prev) => ({ ...prev, [path]: enabled }));
    try {
      const response = await fetch("/api/admin/folders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, enabled }),
      });
      if (!response.ok) throw new Error();
      setFolders((prev) => prev?.map((f) => (f.path === path ? { ...f, enabled } : f)) ?? null);
    } catch {
      toast.error("Could not save the folder setting. Please try again.");
    } finally {
      setPending((prev) => {
        const next = { ...prev };
        delete next[path];
        return next;
      });
      void refresh();
    }
  }

  const search = query.trim().toLowerCase().replaceAll("\\", "/");
  const matches = folders?.filter((f) => displayPath(f.path).toLowerCase().includes(search));
  const enabledCount = folders?.filter((f) => pending[f.path] ?? f.enabled).length ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          <FolderOpenIcon className="text-primary" />
          Indexed Folders
          {folders && <Badge variant="secondary">{enabledCount} of {folders.length} on</Badge>}
        </CardTitle>
        <CardDescription>
          Turn off a folder to hide its songs on the server and connected apps. Files and playlist
          entries stay saved. Subfolders have their own switches.
        </CardDescription>
        <CardAction>
          <Button variant="outline" size="icon" aria-label="Refresh folders" onPress={refresh}>
            <ArrowsClockwiseIcon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Could not load indexed folders. Refresh to try again.
          </p>
        )}
        {!folders && !error && <p role="status">Loading folders…</p>}
        {folders?.length === 0 && <p>Scan a drive or add songs to see indexed folders here.</p>}
        {!!folders?.length && (
          <>
            <Input
              type="search"
              aria-label="Search indexed folders"
              placeholder="Search by folder or drive"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {!matches?.length && <p role="status">No folders match your search.</p>}
            <ul className="divide-y divide-border">
              {matches?.map(({ path, count, enabled }) => {
                const label = displayPath(path);
                const on = pending[path] ?? enabled;
                return (
                  <li key={path} className="flex items-center gap-3 py-3.5">
                    <FolderIcon className="size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium [overflow-wrap:anywhere]">{label}</p>
                      <p className="text-xs text-muted-foreground">
                        {count.toLocaleString()} {count === 1 ? "song" : "songs"}
                        {path in pending ? " · Saving…" : !on ? " · Hidden" : ""}
                      </p>
                    </div>
                    <Switch
                      aria-label={label}
                      isSelected={on}
                      isDisabled={path in pending}
                      onChange={(value) => void toggle(path, value)}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
