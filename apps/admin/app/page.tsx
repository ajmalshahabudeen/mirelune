import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthBootstrapStatus, getCurrentAdminSession } from "@/lib/auth-dal";

async function RootEntryRedirect() {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }

  const { isFirstUser } = await getAuthBootstrapStatus();
  redirect(isFirstUser ? "/register" : "/login");
  return null;
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-xs text-zinc-400">
          Redirecting...
        </div>
      }
    >
      <RootEntryRedirect />
    </Suspense>
  );
}
