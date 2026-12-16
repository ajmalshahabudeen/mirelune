import { getCurrentUserSession } from "@/lib/auth-dal";
import { applyCorsHeaders } from "@/lib/cors";
import {
  fetchUserLibrary,
  parseSyncRequest,
  syncUserLibrary,
} from "@/lib/library-sync";

export async function GET(request: Request) {
  const session = await getCurrentUserSession(request.headers);
  if (!session) {
    return applyCorsHeaders(
      request,
      Response.json(
        { ok: false, error: "Authentication required" },
        { status: 401 },
      ),
    );
  }

  try {
    const data = await fetchUserLibrary(session.user.id);
    return applyCorsHeaders(
      request,
      Response.json(data, {
        headers: { "cache-control": "no-store" },
      }),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load synced library";
    return applyCorsHeaders(
      request,
      Response.json({ ok: false, error: message }, { status: 500 }),
    );
  }
}

export async function POST(request: Request) {
  const session = await getCurrentUserSession(request.headers);
  if (!session) {
    return applyCorsHeaders(
      request,
      Response.json(
        { ok: false, error: "Authentication required" },
        { status: 401 },
      ),
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return applyCorsHeaders(
      request,
      Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 }),
    );
  }

  const parsed = parseSyncRequest(body);
  if (!parsed.ok) {
    return applyCorsHeaders(
      request,
      Response.json({ ok: false, error: parsed.error }, { status: 400 }),
    );
  }

  try {
    const result = await syncUserLibrary(session.user.id, parsed.data);
    return applyCorsHeaders(
      request,
      Response.json(result, {
        headers: { "cache-control": "no-store" },
      }),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to synchronize library";
    return applyCorsHeaders(
      request,
      Response.json({ ok: false, error: message }, { status: 500 }),
    );
  }
}

export async function OPTIONS(request: Request) {
  return applyCorsHeaders(request, new Response(null, { status: 204 }));
}
