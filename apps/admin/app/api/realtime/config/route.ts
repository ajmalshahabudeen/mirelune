import { connection } from "next/server";
import { getCurrentAdminSession } from "@/lib/auth-dal";

export async function GET() {
  await connection();
  const adminSession = await getCurrentAdminSession();
  if (!adminSession) {
    return Response.json(
      { ok: false, error: "Administrator authentication required" },
      { status: 401 },
    );
  }

  return Response.json(
    {
      ok: true,
      fastApiPort: Number(process.env.FASTAPI_PORT || 38468),
      wsUrlOverride: process.env.NEXT_PUBLIC_WS_URL?.trim() || null,
    },
    {
      headers: {
        "cache-control": "no-store",
      },
    },
  );
}
