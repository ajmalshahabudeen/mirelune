import type { ReactNode } from "react";
import { Suspense } from "react";
import { DashboardNav } from "@/components/dashboard-nav";
import { requireAdminSession } from "@/lib/auth-dal";

async function DashboardShell({ children }: { children: ReactNode }) {
  const { user } = await requireAdminSession();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <DashboardNav user={user} />
      {children}
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-xs text-zinc-400">
          Verifying administrator session...
        </div>
      }
    >
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
