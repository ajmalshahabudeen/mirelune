import { expect, test } from "bun:test";
import { resolveBaseURL } from "better-auth";

test("admin auth uses the configured HTTPS origin behind a proxy and still accepts local and LAN hosts", async () => {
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

    for (const host of [
      `localhost:${port}`,
      `127.0.0.1:${port}`,
      "admin.kiri.local",
      `192.168.1.50:${port}`,
      `10.0.2.2:${port}`,
    ]) {
      const local = new Headers({ host, "x-forwarded-proto": "http" });
      expect(resolve(local)).toBe(`http://${host}/api/auth`);
      expect(context.isTrustedOrigin(`http://${host}`)).toBe(true);
    }

    expect(context.isTrustedOrigin("mirelune://")).toBe(true);
    expect(context.isTrustedOrigin("mirelune://settings")).toBe(true);
    expect(context.isTrustedOrigin("exp://192.168.1.50:8081")).toBe(true);
  } finally {
    if (previousUrl === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousUrl;
  }
}, 15000);

test("mobile registration creates normal active users and admin panel blocks non-admin login", async () => {
  const { auth } = await import("./auth");
  const { prisma } = await import("@workspace/db");

  const origCount = prisma.user.count;
  const origFindUnique = prisma.user.findUnique;
  try {
    (prisma.user as unknown as { count: () => Promise<number> }).count = async () => 0;

    const userCreateHook = auth.options.databaseHooks?.user?.create?.before;
    expect(userCreateHook).toBeDefined();

    // Even when 0 users exist, mobile sign-up must create a normal non-admin active user.
    const mobileUserResult = await userCreateHook!(
      { name: "Listener", email: "listener@example.com" } as never,
      {
        path: "/sign-up/email",
        headers: new Headers({ "expo-origin": "mirelune://" }),
      } as never,
    );
    expect(mobileUserResult).toEqual({
      data: {
        name: "Listener",
        email: "listener@example.com",
        role: "user",
        banned: false,
        banReason: null,
      },
    });

    // Web first-user sign-up still grants admin role.
    const adminUserResult = await userCreateHook!(
      { name: "Admin", email: "admin@example.com" } as never,
      {
        path: "/sign-up/email",
        headers: new Headers({ origin: "http://localhost:38466" }),
      } as never,
    );
    expect(adminUserResult).toEqual({
      data: {
        name: "Admin",
        email: "admin@example.com",
        role: "admin",
        banned: false,
        banReason: null,
        emailVerified: true,
      },
    });

    const sessionCreateHook = auth.options.databaseHooks?.session?.create?.before;
    expect(sessionCreateHook).toBeDefined();

    // Normal user can sign into mobile app, but is blocked from admin web panel.
    (prisma.user as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      role: "user",
      banned: false,
      banReason: null,
    });
    await expect(
      sessionCreateHook!(
        { userId: "u1" } as never,
        { headers: new Headers({ "expo-origin": "mirelune://" }) } as never,
      ),
    ).resolves.toBeUndefined();

    await expect(
      sessionCreateHook!(
        { userId: "u1" } as never,
        { headers: new Headers({ origin: "http://localhost:38466" }) } as never,
      ),
    ).rejects.toThrow("Administrator role is required to access Mirelune Admin.");

    // Admin user can sign into both mobile app and admin web panel.
    (prisma.user as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      role: "admin",
      banned: false,
      banReason: null,
    });
    await expect(
      sessionCreateHook!(
        { userId: "u2" } as never,
        { headers: new Headers({ "expo-origin": "mirelune://" }) } as never,
      ),
    ).resolves.toBeUndefined();
    await expect(
      sessionCreateHook!(
        { userId: "u2" } as never,
        { headers: new Headers({ origin: "http://localhost:38466" }) } as never,
      ),
    ).resolves.toBeUndefined();

    // Banned/suspended user is blocked on both mobile and admin.
    (prisma.user as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      role: "user",
      banned: true,
      banReason: "Suspended",
    });
    await expect(
      sessionCreateHook!(
        { userId: "u3" } as never,
        { headers: new Headers({ "expo-origin": "mirelune://" }) } as never,
      ),
    ).rejects.toThrow("Suspended");
  } finally {
    prisma.user.count = origCount;
    prisma.user.findUnique = origFindUnique;
  }
});
