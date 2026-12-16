import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@workspace/auth";
import { prisma } from "@workspace/db";

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: string;
  banned: boolean;
  twoFactorEnabled: boolean;
}

export type AuthUserSummary = AdminUserSummary;

export async function getCurrentUserSession(reqHeaders?: Headers): Promise<{
  user: AuthUserSummary;
  sessionId: string;
} | null> {
  const effectiveHeaders = reqHeaders ?? (await headers());
  const sessionResult = await auth.api.getSession({ headers: effectiveHeaders });
  if (!sessionResult?.user || !sessionResult?.session) {
    return null;
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionResult.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      username: true,
      role: true,
      banned: true,
      twoFactorEnabled: true,
    },
  });

  if (!dbUser || dbUser.banned) {
    return null;
  }

  return {
    user: {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      username: dbUser.username,
      role: dbUser.role ?? "user",
      banned: Boolean(dbUser.banned),
      twoFactorEnabled: Boolean(dbUser.twoFactorEnabled),
    },
    sessionId: sessionResult.session.id,
  };
}

export async function getCurrentAdminSession(): Promise<{
  user: AdminUserSummary;
  sessionId: string;
} | null> {
  const result = await getCurrentUserSession();
  if (!result || result.user.role !== "admin") {
    return null;
  }
  return result;
}

export async function requireAdminSession() {
  const result = await getCurrentAdminSession();
  if (!result) {
    redirect("/login");
  }
  return result;
}

export async function getAuthBootstrapStatus(): Promise<{
  isFirstUser: boolean;
  hasGoogleOAuth: boolean;
}> {
  let userCount = 0;
  try {
    userCount = await prisma.user.count();
  } catch {
    userCount = 0;
  }
  const hasGoogleOAuth =
    Boolean(process.env.GOOGLE_CLIENT_ID?.trim()) &&
    Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim());

  return {
    isFirstUser: userCount === 0,
    hasGoogleOAuth,
  };
}
