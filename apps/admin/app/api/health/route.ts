import { connection } from "next/server";

export async function GET() {
  await connection();
  const googleOAuthEnabled =
    Boolean(process.env.GOOGLE_CLIENT_ID?.trim()) &&
    Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim());

  return Response.json(
    {
      ok: true,
      service: "mirelune-admin",
      port: Number(process.env.PORT ?? 38466),
      apiUrl: process.env.INTERNAL_API_URL ?? "http://127.0.0.1:38468",
      googleOAuthEnabled,
    },
    {
      headers: {
        "cache-control": "no-store",
      },
    },
  );
}
