const PRIVATE_IPV4_RE =
  /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function isAllowedCorsOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const adminPort = process.env.PORT || process.env.ADMIN_PORT || "38466";
    if (
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      (parsed.port === "8081" || parsed.port === adminPort)
    ) {
      return true;
    }
    if (
      PRIVATE_IPV4_RE.test(parsed.hostname) &&
      (parsed.port === "8081" || parsed.port === adminPort)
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

export function applyCorsHeaders(request: Request, response: Response): Response {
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
    "content-type, authorization, cookie, expo-origin, x-skip-oauth-proxy, x-mirelune-client",
  );
  headers.append("vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
