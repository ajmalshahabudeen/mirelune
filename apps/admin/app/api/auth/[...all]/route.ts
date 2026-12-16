import { auth } from "@workspace/auth";
import { toNextJsHandler } from "@workspace/auth/next-js";

const handler = toNextJsHandler(auth);

function isAllowedCorsOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      (parsed.port === "8081" ||
        parsed.port === (process.env.PORT || process.env.ADMIN_PORT || "38466"))
    ) {
      return true;
    }
    const configured = process.env.BETTER_AUTH_URL?.trim();
    if (configured && parsed.origin === new URL(configured).origin) {
      return true;
    }
    return parsed.hostname.endsWith(".kiri.local");
  } catch {
    return false;
  }
}

function applyCorsHeaders(request: Request, response: Response): Response {
  const origin = request.headers.get("origin");
  if (!isAllowedCorsOrigin(origin)) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-credentials", "true");
  headers.set(
    "access-control-allow-methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  headers.set(
    "access-control-allow-headers",
    "content-type, authorization, expo-origin, x-skip-oauth-proxy, x-mirelune-client",
  );
  headers.append("vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function GET(request: Request) {
  const res = await handler.GET(request);
  return applyCorsHeaders(request, res);
}

export async function POST(request: Request) {
  const res = await handler.POST(request);
  return applyCorsHeaders(request, res);
}

export async function OPTIONS(request: Request) {
  return applyCorsHeaders(request, new Response(null, { status: 204 }));
}
