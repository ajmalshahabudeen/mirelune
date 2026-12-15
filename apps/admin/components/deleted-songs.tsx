"use client";

import { useEffect, useState } from "react";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table";
import { useRealtime } from "@/components/realtime-provider";

interface HistoryPage {
  items: {
    track_id: number;
    title: string;
    file_path: string;
    deleted_at: string;
    duration_seconds: number | null;
  }[];
  more: boolean;
}

export async function deletionCode(source: "phone" | "dashboard"): Promise<string> {
  const response = await fetch("/api/admin/deletions?source=" + source, { method: "POST" });
  if (!response.ok) throw new Error("Could not authorize file deletion.");
  return (await response.json()).code;
}

export function PhoneDeletionCode() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(""), 300000);
    return () => clearTimeout(timer);
  }, [code]);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button variant="outline" size="sm" isDisabled={busy} onPress={async () => {
        setBusy(true);
        setFailed(false);
        try { setCode(await deletionCode("phone")); }
        catch { setFailed(true); }
        finally { setBusy(false); }
      }}>
        {code ? "New phone deletion code" : "Phone deletion code"}
      </Button>
      {code && <>
        <code className="select-all font-semibold tracking-wider">{code}</code>
        <span className="text-muted-foreground">One batch · 5 minutes · 3 attempts. A new phone code replaces the previous one.</span>
        <Button size="sm" variant="ghost" onPress={() => setCode("")}>Hide</Button>
      </>}
      {failed && <p role="alert">Could not generate a code. Please retry.</p>}
    </div>
  );
}

export function DeletedSongs({ historyRevision }: { historyRevision: number }) {
  const { subscribe } = useRealtime();
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => subscribe((event) => {
    if (event.type === "tracks.updated" || event.type === "hello" || event.type === "tracks.db_changed") {
      setRevision((v) => v + 1);
    }
  }), [subscribe]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, offset: String(offset) });
        const res = await fetch("/api/admin/deletions?" + params, {
          signal: controller.signal, cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const result: HistoryPage = await res.json();
        if (!controller.signal.aborted) {
          setPage(result);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, offset, revision, historyRevision]);

  function goTo(next: number) {
    setPage(null);
    setOffset(next);
  }

  return (
    <Card id="deletion-history">
      <CardHeader>
        <CardTitle>Deleted songs</CardTitle>
        <CardDescription>Files deleted from server drives and cloud storage. Times use your local time zone.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex justify-between gap-2">
          <Input type="search" className="max-w-sm" aria-label="Search deleted songs"
            placeholder="Search song or location" value={query}
            onChange={(event) => { setQuery(event.target.value); goTo(0); }} />
          <Button variant="outline" size="sm" onPress={() => setRevision((v) => v + 1)}>Refresh</Button>
        </div>
        {error && <p role="alert" className="text-destructive">Could not load deletion history. Refresh to retry.</p>}
        {!page && !error && <p role="status">Loading deletion history…</p>}
        {page && (page.items.length ? (
          <Table aria-label="Deleted songs">
            <TableHeader>
              <TableHead id="title" isRowHeader>Song</TableHead>
              <TableHead id="path">Location</TableHead>
              <TableHead id="deleted">Deleted at</TableHead>
              <TableHead id="duration">Duration</TableHead>
            </TableHeader>
            <TableBody>
              {page.items.map((row) => {
                const seconds = row.duration_seconds == null ? null : Math.floor(row.duration_seconds);
                return (
                  <TableRow key={row.track_id} id={row.track_id}>
                    <TableCell className="max-w-64 whitespace-normal font-medium">{row.title}</TableCell>
                    <TableCell className="max-w-md font-mono text-xs whitespace-normal break-all">{row.file_path}</TableCell>
                    <TableCell><time dateTime={row.deleted_at}>{new Date(row.deleted_at).toLocaleString()}</time></TableCell>
                    <TableCell className="tabular-nums">{seconds === null ? "—" :
                      Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : <p>{query ? "No matching songs." : "No songs deleted yet."}</p>)}
        {(offset > 0 || page?.more) && (
          <div className="flex items-center justify-end gap-3 text-sm">
            <Button size="sm" variant="outline" isDisabled={!offset} onPress={() => goTo(offset - 25)}>Previous</Button>
            Page {offset / 25 + 1}
            <Button size="sm" variant="outline" isDisabled={!page?.more} onPress={() => goTo(offset + 25)}>Next</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
