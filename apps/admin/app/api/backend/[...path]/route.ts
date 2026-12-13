import type { NextRequest } from "next/server";
import { getCurrentAdminSession } from "@/lib/auth-dal";

const DEFAULT_API_URL = "http://127.0.0.1:38468";

function resolveBackendBaseUrl(): string {
  const raw = process.env.INTERNAL_API_URL || DEFAULT_API_URL;
  return raw.replace(/\/+$/, "");
}

async function forwardRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const adminSession = await getCurrentAdminSession();
  if (!adminSession) {
    return Response.json(
      { ok: false, error: "Administrator session required" },
      { status: 401 },
    );
  }

  const { path } = await context.params;
  const targetUrl = new URL(`${resolveBackendBaseUrl()}/${path.join("/")}`);
  targetUrl.search = request.nextUrl.search;

  const forwardHeaders = new Headers();
  const contentType = request.headers.get("content-type");
  const range = request.headers.get("range");
  const accept = request.headers.get("accept");

  if (contentType) forwardHeaders.set("content-type", contentType);
  if (range) forwardHeaders.set("range", range);
  if (accept) forwardHeaders.set("accept", accept);
  forwardHeaders.set("x-mirelune-admin-id", adminSession.user.id);

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const isMultipart = Boolean(contentType?.includes("multipart/form-data"));

  try {
    const fetchInit: RequestInit & { duplex?: "half" } = {
      method,
      headers: forwardHeaders,
      cache: "no-store",
    };
    if (hasBody) {
      if (isMultipart && request.body) {
        fetchInit.body = request.body;
        fetchInit.duplex = "half";
      } else {
        fetchInit.body = await request.arrayBuffer();
      }
    }

    const upstream = await fetch(targetUrl, fetchInit);

    const responseHeaders = new Headers();
    for (const header of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "cache-control",
    ]) {
      const value = upstream.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backend request failed";
    return Response.json(
      { ok: false, error: message, target: targetUrl.origin },
      { status: 503 },
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return forwardRequest(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return forwardRequest(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return forwardRequest(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return forwardRequest(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return forwardRequest(request, context);
}
