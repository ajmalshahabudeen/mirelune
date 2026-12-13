import { headers } from "next/headers";
import { auth } from "@workspace/auth";
import { prisma } from "@workspace/db";
import { getCurrentAdminSession } from "@/lib/auth-dal";

export async function GET() {
  const adminSession = await getCurrentAdminSession();
  if (!adminSession) {
    return Response.json(
      { ok: false, error: "Administrator authentication required" },
      { status: 401 },
    );
  }

  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      username: true,
      role: true,
      banned: true,
      banReason: true,
      emailVerified: true,
      twoFactorEnabled: true,
      createdAt: true,
    },
    orderBy: [{ banned: "desc" }, { createdAt: "desc" }],
  });

  return Response.json({
    ok: true,
    currentUserId: adminSession.user.id,
    users: users.map((u) => ({
      ...u,
      banned: Boolean(u.banned),
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
      createdAt: u.createdAt.toISOString(),
    })),
  });
}

interface AdminUserMutation {
  action: "approve" | "revoke" | "delete" | "create";
  userId?: string;
  name?: string;
  email?: string;
  username?: string;
  password?: string;
  role?: "admin" | "user";
}

export async function POST(request: Request) {
  const adminSession = await getCurrentAdminSession();
  if (!adminSession) {
    return Response.json(
      { ok: false, error: "Administrator authentication required" },
      { status: 401 },
    );
  }

  let body: AdminUserMutation;
  try {
    body = (await request.json()) as AdminUserMutation;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action === "approve") {
    if (!body.userId) {
      return Response.json({ ok: false, error: "Missing userId" }, { status: 400 });
    }
    const updated = await prisma.user.update({
      where: { id: body.userId },
      data: {
        banned: false,
        banReason: null,
        banExpires: null,
        role: "admin",
        emailVerified: true,
      },
      select: { id: true, email: true, role: true, banned: true },
    });
    return Response.json({ ok: true, user: updated });
  }

  if (body.action === "revoke") {
    if (!body.userId) {
      return Response.json({ ok: false, error: "Missing userId" }, { status: 400 });
    }
    if (body.userId === adminSession.user.id) {
      return Response.json(
        { ok: false, error: "You cannot revoke your own active admin account." },
        { status: 400 },
      );
    }
    await prisma.$transaction([
      prisma.user.update({
        where: { id: body.userId },
        data: {
          banned: true,
          banReason: "Access revoked by administrator",
          role: "user",
        },
      }),
      prisma.session.deleteMany({
        where: { userId: body.userId },
      }),
    ]);
    return Response.json({ ok: true });
  }

  if (body.action === "delete") {
    if (!body.userId) {
      return Response.json({ ok: false, error: "Missing userId" }, { status: 400 });
    }
    if (body.userId === adminSession.user.id) {
      return Response.json(
        { ok: false, error: "You cannot delete your own active admin account." },
        { status: 400 },
      );
    }
    await prisma.user.delete({ where: { id: body.userId } });
    return Response.json({ ok: true });
  }

  if (body.action === "create") {
    if (!body.name?.trim() || !body.email?.trim() || !body.password) {
      return Response.json(
        { ok: false, error: "Name, email, and password are required." },
        { status: 400 },
      );
    }
    const reqHeaders = await headers();
    const role = body.role === "user" ? "user" : "admin";
    const created = await auth.api.createUser({
      headers: reqHeaders,
      body: {
        name: body.name.trim(),
        email: body.email.trim().toLowerCase(),
        password: body.password,
        role,
        data: {
          emailVerified: true,
          ...(body.username?.trim() ? { username: body.username.trim() } : {}),
        },
      },
    });
    return Response.json({ ok: true, user: created.user }, { status: 201 });
  }

  return Response.json({ ok: false, error: "Unsupported action" }, { status: 400 });
}
