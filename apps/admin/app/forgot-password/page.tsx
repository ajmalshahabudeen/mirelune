import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { LoadingScreen } from "@/components/loading-screen";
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
      <Suspense fallback={<LoadingScreen />}>
        <ForgotPasswordContent />
      </Suspense>
    </AuthShell>
  );
}
