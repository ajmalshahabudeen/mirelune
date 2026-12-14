"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowsClockwiseIcon,
  CloudArrowUpIcon,
  CloudIcon,
  FolderOpenIcon,
  HardDriveIcon,
  MusicNotesIcon,
  PlusIcon,
  XIcon,
} from "@phosphor-icons/react"
import { Button, LinkButton } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Progress } from "@workspace/ui/components/progress"
import { toast } from "sonner"

interface Destination {
  key: string
  label: string
  upload_path: string | null
  total_bytes: number
  free_bytes: number
  used_bytes: number
}

function bytes(value: number) {
  if (!value) return "0 B"
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4)
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${["B", "KB", "MB", "GB", "TB"][index]}`
}

function fileKey(file: File) {
  return JSON.stringify([file.webkitRelativePath || file.name, file.size, file.lastModified])
}

function send(file: File, destination: string, progress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData()
    form.append("destination", destination)
    form.append("files", file, file.name)
    const xhr = new XMLHttpRequest()
    xhr.open("POST", "/api/backend/api/tracks/upload")
    xhr.responseType = "json"
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total) progress(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status === 200 && xhr.response?.uploaded?.length) resolve()
      else
        reject(
          new Error(xhr.response?.errors?.[0]?.error || xhr.response?.detail || "Upload failed")
        )
    }
    xhr.onerror = () => reject(new Error("Network error. Check your connection."))
    xhr.send(form)
  })
}

export default function UploadPage() {
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [excluded, setExcluded] = useState(new Set<string>())
  const [drives, setDrives] = useState<Destination[] | null>(null)
  const [driveKey, setDriveKey] = useState("")
  const [revision, setRevision] = useState(0)
  const [progress, setProgress] = useState<number | null>(null)
  const uploading = progress !== null
  const selected = files.filter((f) => !excluded.has(fileKey(f)))
  const total = selected.reduce((sum, f) => sum + f.size, 0)
  const target = drives?.find((d) => d.key === driveKey)
  const tooLarge = !!target && target.total_bytes > 0 && total > target.free_bytes

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const res = await fetch("/api/backend/api/drives", { cache: "no-store" })
        if (!res.ok) throw new Error()
        const data: { drives: Destination[] } = await res.json()
        if (active) setDrives(data.drives.filter((d) => d.upload_path))
      } catch {
        if (active) {
          setDrives([])
          toast.error("Could not load destinations. Refresh to try again.")
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [revision])

  function addFiles(element: HTMLInputElement) {
    const additions = Array.from(element.files ?? []).filter((f) =>
      /\.(mp3|flac|wav|m4a|aac|ogg|opus|wma|alac|aiff)$/i.test(f.name)
    )
    element.value = ""
    if (!additions.length) {
      toast.error("No supported audio files found.")
      return
    }
    const next = new Map(files.map((f) => [fileKey(f), f]))
    const unchecked = new Set(excluded)
    for (const file of additions) {
      next.set(fileKey(file), file)
      unchecked.delete(fileKey(file))
    }
    setFiles([...next.values()])
    setExcluded(unchecked)
  }

  async function upload() {
    if (!target || !selected.length || uploading || tooLarge) return
    setProgress(0)
    const sent = new Set<File>()
    let error = ""
    for (const [index, file] of selected.entries()) {
      try {
        await send(file, target.key, (fraction) =>
          setProgress(Math.round(((index + fraction) / selected.length) * 100))
        )
        sent.add(file)
      } catch (cause) {
        error = file.name + " — " + (cause instanceof Error ? cause.message : "Upload failed")
        break
      }
    }
    setProgress(null)
    setFiles(files.filter((f) => !sent.has(f)))
    if (sent.size)
      toast.success(
        `Uploaded ${sent.size} ${sent.size === 1 ? "song" : "songs"} to ${target.label}`
      )
    if (error) toast.error(error)
    setRevision((n) => n + 1)
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
        <h1 className="text-3xl font-semibold tracking-tight">Upload songs</h1>
        <LinkButton href="/dashboard/music" variant="outline">
          <MusicNotesIcon />
          Music library
        </LinkButton>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Audio files</CardTitle>
            <CardDescription>
              {selected.length} selected · {bytes(total)}
            </CardDescription>
            <CardAction>
              <Button size="sm" onPress={() => input.current?.click()} isDisabled={uploading}>
                <PlusIcon />
                Add files
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <input
              ref={input}
              hidden
              multiple
              type="file"
              accept="audio/*,.flac,.opus,.m4a,.wma,.aiff,.alac"
              onChange={(e) => addFiles(e.currentTarget)}
            />
            <input
              ref={folder}
              hidden
              multiple
              type="file"
              {...{ webkitdirectory: "" }}
              onChange={(e) => addFiles(e.currentTarget)}
            />
            <Button
              variant="outline"
              isDisabled={uploading}
              onPress={() => folder.current?.click()}
            >
              <FolderOpenIcon />
              Choose a folder
            </Button>
            {!files.length && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Add songs or choose a folder to browse its audio files.
              </p>
            )}
            <ul className="max-h-[54vh] divide-y overflow-y-auto">
              {files.map((file) => {
                const key = fileKey(file)
                return (
                  <li key={key} className="flex items-center gap-3 py-3">
                    <Checkbox
                      aria-label={file.name}
                      isDisabled={uploading}
                      isSelected={!excluded.has(key)}
                      onChange={(on) => {
                        const next = new Set(excluded)
                        if (on) next.delete(key)
                        else next.add(key)
                        setExcluded(next)
                      }}
                    />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="truncate font-medium">{file.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {bytes(file.size)} {file.webkitRelativePath}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      isDisabled={uploading}
                      aria-label={`Remove ${file.name}`}
                      onPress={() => setFiles(files.filter((f) => f !== file))}
                    >
                      <XIcon />
                    </Button>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Save to</CardTitle>
            <CardDescription>Choose a server location.</CardDescription>
            <CardAction>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Refresh locations"
                isDisabled={uploading}
                onPress={() => setRevision((n) => n + 1)}
              >
                <ArrowsClockwiseIcon />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {!drives && <p role="status">Loading locations…</p>}
            {drives?.length === 0 && <p>No writable drives or active S3 storage found.</p>}
            {drives?.map((d) => (
              <label
                key={d.key}
                className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 has-checked:border-primary has-checked:bg-primary/5"
              >
                {d.key === "s3" ? <CloudIcon size={20} /> : <HardDriveIcon size={20} />}
                <span className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  <strong>{d.label}</strong>
                  <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
                    {d.upload_path}
                  </span>
                  <span className="text-xs tabular-nums">
                    {d.total_bytes
                      ? `${bytes(d.free_bytes)} free of ${bytes(d.total_bytes)}`
                      : `${bytes(d.used_bytes)} indexed · Capacity unavailable`}
                  </span>
                </span>
                <input
                  type="radio"
                  name="destination"
                  className="accent-primary"
                  disabled={uploading}
                  checked={driveKey === d.key}
                  onChange={() => setDriveKey(d.key)}
                />
              </label>
            ))}
            {tooLarge && (
              <p role="alert" className="text-sm text-destructive">
                Not enough free space on this drive.
              </p>
            )}
            {uploading && <Progress value={progress} aria-label="Upload progress" />}
            <Button
              onPress={upload}
              isDisabled={!selected.length || !target || tooLarge || uploading}
            >
              <CloudArrowUpIcon />
              {uploading
                ? `Uploading ${progress}%`
                : `Upload ${selected.length || ""} ${selected.length === 1 ? "song" : "songs"}`}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
