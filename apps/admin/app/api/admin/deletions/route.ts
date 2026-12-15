import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@workspace/db";
import { getCurrentAdminSession } from "@/lib/auth-dal";

export async function POST() {
  if (!(await getCurrentAdminSession())) {
    return Response.json({ error: "Administrator session required" }, { status: 401 });
  }
  const code = randomBytes(6).toString("hex");
  const digest = createHash("sha256").update(code).digest("hex");
  await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM track_deletion_grants WHERE expires_at <= now()`,
    prisma.$executeRaw`INSERT INTO track_deletion_grants (digest, expires_at)
      VALUES (${digest}, now() + interval '5 minutes')`,
  ]);
  return Response.json({ code }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  if (!(await getCurrentAdminSession())) {
    return Response.json({ error: "Administrator session required" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const offset = Number(params.get("offset"));
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Response.json({ error: "Invalid page" }, { status: 400 });
  }
  const query = (params.get("q") ?? "").trim();
  const rows = await prisma.$queryRaw<{
    track_id: number; title: string; file_path: string; deleted_at: Date; duration_seconds: number | null;
  }[]>`
    SELECT track_id, title, file_path, deleted_at, duration_seconds
    FROM deleted_tracks
    WHERE strpos(lower(title), lower(${query})) > 0 OR strpos(lower(file_path), lower(${query})) > 0
    ORDER BY deleted_at DESC, track_id DESC LIMIT 26 OFFSET ${offset}
  `;
  return Response.json({ items: rows.slice(0, 25), more: rows.length > 25 }, {
    headers: { "Cache-Control": "no-store" },
  });
}
