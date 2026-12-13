import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { getAuthBootstrapStatus, getCurrentAdminSession } from "@/lib/auth-dal";

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }

  const [{ isFirstUser, hasGoogleOAuth }, resolvedParams] = await Promise.all([
    getAuthBootstrapStatus(),
    searchParams,
  ]);

  const nextPath =
    resolvedParams.next && resolvedParams.next.startsWith("/dashboard")
      ? resolvedParams.next
      : "/dashboard";

  return (
    <LoginForm
      isFirstUser={isFirstUser}
      hasGoogleOAuth={hasGoogleOAuth}
      nextPath={nextPath}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <AuthShell
      title="Sign in to Mirelune"
      subtitle="Administrator access required for drive scanning and server controls."
    >
      <Suspense fallback={<div className="py-8 text-center text-xs text-zinc-500">Loading...</div>}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
