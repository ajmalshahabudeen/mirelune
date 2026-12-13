import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { getCurrentAdminSession } from "@/lib/auth-dal";

async function ResetPasswordContent({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }
  const params = await searchParams;
  return <ResetPasswordForm initialEmail={params.email ?? ""} />;
}

export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  return (
    <AuthShell
      title="Reset Password"
      subtitle="Enter the 6-digit OTP sent to your email and choose a new password."
    >
      <Suspense fallback={<div className="py-8 text-center text-xs text-zinc-500">Loading...</div>}>
        <ResetPasswordContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
