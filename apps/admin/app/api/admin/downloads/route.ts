import { prisma } from "@workspace/db";
import { getCurrentAdminSession } from "@/lib/auth-dal";

export async function PUT(request: Request) {
  if (!(await getCurrentAdminSession())) {
    return Response.json({ error: "Administrator session required" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const destination = body?.destination;
  if (typeof destination !== "string" || !destination || destination.length > 32) {
    return Response.json({ error: "Choose a download location" }, { status: 400 });
  }

  // Only accept a key currently advertised by the server, never a path supplied by a client.
  const base = process.env.INTERNAL_API_URL || "http://127.0.0.1:38468";
  const response = await fetch(new URL("/api/settings/downloads", base), {
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) {
    return Response.json({ error: "Could not check server storage" }, { status: 503 });
  }
  const { locations } = (await response.json()) as { locations: { key: string }[] };
  if (!locations.some((location) => location.key === destination)) {
    return Response.json(
      { error: "Location unavailable. Refresh and try again." },
      { status: 409 },
    );
  }

  await prisma.$executeRaw`
    INSERT INTO download_settings (id, destination) VALUES ('default', ${destination})
    ON CONFLICT (id) DO UPDATE SET destination = EXCLUDED.destination
  `;
  return Response.json({ destination });
}
