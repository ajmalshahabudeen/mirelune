import { prisma } from "@workspace/db";
import { getCurrentAdminSession } from "@/lib/auth-dal";

// Match the server's hidden_track check for Windows, POSIX and S3.
const fileSuffix = "/[^/]*$|\\\\[^/\\\\]*$";

// The public music API only serves visible tracks. Keep the full index and
// visibility mutations behind the dashboard's authenticated admin session.
export async function GET() {
  if (!(await getCurrentAdminSession())) {
    return Response.json({ error: "Administrator session required" }, { status: 401 });
  }

  const folders = await prisma.$queryRaw<{ path: string; count: number; enabled: boolean }[]>`
    SELECT indexed.path, indexed.count, disabled.path IS NULL AS enabled
    FROM (
      SELECT regexp_replace(file_path, ${fileSuffix}, '') AS path, count(*)::int AS count
      FROM tracks GROUP BY 1
    ) indexed
    LEFT JOIN disabled_track_folders disabled ON disabled.path = indexed.path
    ORDER BY indexed.path
  `;
  return Response.json({ folders }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  if (!(await getCurrentAdminSession())) {
    return Response.json({ error: "Administrator session required" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const path = body?.path;
  const enabled = body?.enabled;
  if (typeof path !== "string" || !path || path.includes("\0") || typeof enabled !== "boolean") {
    return Response.json({ error: "Expected a folder path and enabled state" }, { status: 400 });
  }

  if (enabled) {
    await prisma.$executeRaw`DELETE FROM disabled_track_folders WHERE path = ${path}`;
  } else {
    // Only an existing indexed parent may be disabled. Paths are data, never glob patterns.
    const rows = await prisma.$executeRaw`
      INSERT INTO disabled_track_folders (path)
      SELECT ${path}::text
      WHERE EXISTS (SELECT 1 FROM tracks WHERE regexp_replace(file_path, ${fileSuffix}, '') = ${path})
      ON CONFLICT (path) DO UPDATE SET path = EXCLUDED.path
    `;
    if (!rows) return Response.json({ error: "Folder no longer indexed" }, { status: 404 });
  }
  return Response.json({ path, enabled });
}
