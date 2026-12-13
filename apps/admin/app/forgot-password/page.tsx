import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getCurrentAdminSession } from "@/lib/auth-dal";

async function ForgotPasswordContent() {
  const session = await getCurrentAdminSession();
  if (session) {
    redirect("/dashboard");
  }
  return <ForgotPasswordForm />;
}

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Forgot Password"
      subtitle="Request a 6-digit OTP security code delivered via SMTP."
    >
      <Suspense fallback={<div className="py-8 text-center text-xs text-zinc-500">Loading...</div>}>
        <ForgotPasswordContent />
      </Suspense>
    </AuthShell>
  );
}
