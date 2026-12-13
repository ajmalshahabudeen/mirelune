import type { ReactNode } from "react";
import { Suspense } from "react";
import { DashboardNav } from "@/components/dashboard-nav";
import { LoadingScreen } from "@/components/loading-screen";
import { requireAdminSession } from "@/lib/auth-dal";

async function DashboardShell({ children }: { children: ReactNode }) {
  const { user } = await requireAdminSession();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <DashboardNav user={user} />
      {children}
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <LoadingScreen fullScreen label="Verifying administrator session..." />
      }
    >
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
