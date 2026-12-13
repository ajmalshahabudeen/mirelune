import type { ReactNode } from "react";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { DashboardShell } from "@/components/dashboard-shell";
import { LoadingScreen } from "@/components/loading-screen";
import { requireAdminSession } from "@/lib/auth-dal";

async function DashboardAuthShell({ children }: { children: ReactNode }) {
  const [{ user }, cookieStore] = await Promise.all([
    requireAdminSession(),
    cookies(),
  ]);
  const sidebarCookie = cookieStore.get("sidebar_state")?.value;
  const defaultSidebarOpen = sidebarCookie !== "false";

  return (
    <DashboardShell user={user} defaultSidebarOpen={defaultSidebarOpen}>
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <LoadingScreen fullScreen label="Verifying administrator session..." />
      }
    >
      <DashboardAuthShell>{children}</DashboardAuthShell>
    </Suspense>
  );
}
