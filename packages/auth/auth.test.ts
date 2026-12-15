import { expect, test } from "bun:test";
import { resolveBaseURL } from "better-auth";

test("admin auth uses the configured HTTPS origin behind a proxy and still accepts local hosts", async () => {
  const previousUrl = process.env.BETTER_AUTH_URL;
  const origin = "https://device.tailnet.ts.net";
  process.env.BETTER_AUTH_URL = origin;
  try {
    const { auth } = await import("./auth");
    const context = await auth.$context;
    const resolve = (headers: Headers) =>
      resolveBaseURL(
        auth.options.baseURL,
        "/api/auth",
        headers,
        false,
        auth.options.advanced?.trustedProxyHeaders,
      );
    const port = process.env.PORT || process.env.ADMIN_PORT || "38466";
    const headers = new Headers({
      host: `127.0.0.1:${port}`,
      "x-forwarded-host": "device.tailnet.ts.net",
      "x-forwarded-proto": "https",
    });
    expect(resolve(headers)).toBe(`${origin}/api/auth`);
    expect(context.isTrustedOrigin(`${origin}/dashboard`)).toBe(true);
    expect(context.isTrustedOrigin("http://device.tailnet.ts.net")).toBe(false);
    expect(context.isTrustedOrigin("https://other.tailnet.ts.net")).toBe(false);
    headers.set("x-forwarded-host", "other.tailnet.ts.net");
    expect(() => resolve(headers)).toThrow();

    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, "admin.kiri.local"]) {
      const local = new Headers({ host, "x-forwarded-proto": "http" });
      expect(resolve(local)).toBe(`http://${host}/api/auth`);
      expect(context.isTrustedOrigin(`http://${host}`)).toBe(true);
    }
  } finally {
    if (previousUrl === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousUrl;
  }
});
