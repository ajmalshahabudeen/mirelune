import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/components/auth/register-form";
import { getAuthBootstrapStatus, getCurrentAdminSession } from "@/lib/auth-dal";

async function RegisterContent() {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }

  const { isFirstUser } = await getAuthBootstrapStatus();
  return <RegisterForm isFirstUser={isFirstUser} />;
}

export default function RegisterPage() {
  return (
    <AuthShell
      title="Create Account"
      subtitle="First user becomes administrator; additional users wait for admin approval."
    >
      <Suspense fallback={<div className="py-8 text-center text-xs text-zinc-500">Loading...</div>}>
        <RegisterContent />
      </Suspense>
    </AuthShell>
  );
}
