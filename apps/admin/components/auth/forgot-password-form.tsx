"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { XCircleIcon } from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";

export function ForgotPasswordForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await authClient.emailOtp.requestPasswordReset({
        email: cleanEmail,
      });
      if (res.error) {
        setErrorMsg(res.error.message || "Could not send password reset OTP.");
        return;
      }
      router.push(`/reset-password?email=${encodeURIComponent(cleanEmail)}`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Failed to send OTP code.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {errorMsg ? (
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>Reset Request Failed</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="forgot-email">Account Email Address</FieldLabel>
          <Input
            id="forgot-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
          />
        </Field>

        <Button type="submit" isDisabled={submitting} className="w-full">
          {submitting ? "Sending 6-Digit OTP..." : "Send Reset OTP via Email"}
        </Button>
      </form>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <Link href="/login" className="hover:text-foreground">
          Back to Sign In
        </Link>
        <Link href="/reset-password" className="font-medium text-primary hover:underline">
          Already have an OTP?
        </Link>
      </div>
    </div>
  );
}
