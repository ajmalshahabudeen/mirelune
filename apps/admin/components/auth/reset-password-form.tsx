"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@workspace/ui/components/input-otp";

export function ResetPasswordForm({ initialEmail }: { initialEmail: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (otp.trim().length !== 6) {
      setErrorMsg("Enter the 6-digit OTP code from your email.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await authClient.emailOtp.resetPassword({
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
        password,
      });

      if (res.error) {
        setErrorMsg(res.error.message || "Failed to reset password.");
        return;
      }

      setDone(true);
      setTimeout(() => {
        router.push("/login");
      }, 1500);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Password reset failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <Alert>
          <CheckCircleIcon className="text-primary" />
          <AlertTitle>Password updated</AlertTitle>
          <AlertDescription>
            Your password has been reset. Redirecting you to Sign In...
          </AlertDescription>
        </Alert>
        <Link href="/login" className={buttonVariants({ className: "w-full" })}>
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {errorMsg ? (
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>Reset Failed</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="reset-email">Email Address</FieldLabel>
          <Input
            id="reset-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="reset-otp">6-Digit Email OTP Code</FieldLabel>
          <InputOTP
            id="reset-otp"
            maxLength={6}
            value={otp}
            onChange={(val) => setOtp(val.replace(/\D/g, ""))}
          >
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
            </InputOTPGroup>
            <InputOTPSeparator />
            <InputOTPGroup>
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
        </Field>

        <Field>
          <FieldLabel htmlFor="reset-password">New Password</FieldLabel>
          <Input
            id="reset-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="reset-confirm-password">Confirm New Password</FieldLabel>
          <Input
            id="reset-confirm-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
          />
        </Field>

        <Button type="submit" isDisabled={submitting} className="mt-1 w-full">
          {submitting ? "Updating Password..." : "Reset Password"}
        </Button>
      </form>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <Link href="/forgot-password" className="hover:text-foreground">
          Resend OTP
        </Link>
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
