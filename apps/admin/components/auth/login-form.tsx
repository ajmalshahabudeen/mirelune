"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { InfoIcon, KeyIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";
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
import { Separator } from "@workspace/ui/components/separator";

export function LoginForm({
  isFirstUser,
  hasGoogleOAuth,
  nextPath,
}: {
  isFirstUser: boolean;
  hasGoogleOAuth: boolean;
  nextPath: string;
}) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const value = identifier.trim();
      const isEmail = value.includes("@");
      const res = isEmail
        ? await authClient.signIn.email({ email: value, password })
        : await authClient.signIn.username({ username: value, password });

      if (res.error) {
        setErrorMsg(res.error.message || "Unable to sign in.");
        return;
      }

      const data = res.data as { twoFactorRedirect?: boolean } | null;
      if (data?.twoFactorRedirect) {
        setTwoFactorRequired(true);
        setInfoMsg("Two-factor authentication is enabled on your account.");
        return;
      }

      router.push(nextPath || "/dashboard");
      router.refresh();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyTwoFactor(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const cleanCode = twoFactorCode.trim();
      const res = await authClient.twoFactor.verifyTotp({
        code: cleanCode,
      });
      if (res.error) {
        const otpFallback = await authClient.twoFactor.verifyOtp({
          code: cleanCode,
        });
        if (otpFallback.error) {
          setErrorMsg(
            otpFallback.error.message || res.error.message || "Invalid 2FA code.",
          );
          return;
        }
      }
      router.push(nextPath || "/dashboard");
      router.refresh();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "2FA verification failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendEmailTwoFactorOtp() {
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await authClient.twoFactor.sendOtp();
    if (res.error) {
      setErrorMsg(res.error.message || "Could not send 2FA email OTP.");
    } else {
      setInfoMsg("Security code sent to your email address.");
    }
  }

  async function handlePasskeySignIn() {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await authClient.signIn.passkey();
      if (res.error) {
        setErrorMsg(res.error.message || "Passkey authentication failed.");
        return;
      }
      router.push(nextPath || "/dashboard");
      router.refresh();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Passkey authentication failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await authClient.signIn.social({
        provider: "google",
        callbackURL: nextPath || "/dashboard",
      });
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Google sign-in failed.",
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {isFirstUser ? (
        <Alert className="border-primary/35 bg-primary/5">
          <WarningIcon className="text-primary" />
          <AlertTitle>Initial setup required</AlertTitle>
          <AlertDescription className="gap-3">
            <span>
              No users exist yet. Register the first account to become the Mirelune Administrator.
            </span>
            <Link
              href="/register"
              className={buttonVariants({ size: "sm", className: "w-fit" })}
            >
              Create First Admin Account
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      {errorMsg ? (
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>Authentication Error</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      ) : null}

      {infoMsg ? (
        <Alert>
          <InfoIcon className="text-primary" />
          <AlertTitle>Verification Required</AlertTitle>
          <AlertDescription>{infoMsg}</AlertDescription>
        </Alert>
      ) : null}

      {twoFactorRequired ? (
        <form onSubmit={handleVerifyTwoFactor} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="login-2fa">
              6-Digit Authenticator or Email Code
            </FieldLabel>
            <InputOTP
              id="login-2fa"
              maxLength={6}
              value={twoFactorCode}
              onChange={(val) => setTwoFactorCode(val.replace(/\D/g, ""))}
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

          <Button type="submit" isDisabled={submitting} className="w-full">
            {submitting ? "Verifying..." : "Verify & Enter Dashboard"}
          </Button>

          <Button
            type="button"
            variant="link"
            size="sm"
            onPress={handleSendEmailTwoFactorOtp}
            className="mx-auto"
          >
            Send 2FA code to email instead
          </Button>
        </form>
      ) : (
        <form onSubmit={handlePasswordSignIn} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="login-identifier">Email or Username</FieldLabel>
            <Input
              id="login-identifier"
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@example.com or username"
            />
          </Field>

          <Field>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="login-password">Password</FieldLabel>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </Field>

          <Button type="submit" isDisabled={submitting} className="w-full">
            {submitting ? "Signing in..." : "Sign In"}
          </Button>
        </form>
      )}

      {!twoFactorRequired ? (
        <div className="flex flex-col gap-3">
          <Separator />
          <Button
            type="button"
            variant="outline"
            isDisabled={submitting}
            onPress={handlePasskeySignIn}
            className="w-full"
          >
            <KeyIcon />
            Sign in with Passkey
          </Button>

          {hasGoogleOAuth ? (
            <Button
              type="button"
              variant="outline"
              isDisabled={submitting}
              onPress={handleGoogleSignIn}
              className="w-full"
            >
              Continue with Google
            </Button>
          ) : null}
        </div>
      ) : null}

      <p className="text-center text-xs text-muted-foreground">
        {isFirstUser ? "Setting up for the first time? " : "Need admin access? "}
        <Link href="/register" className="font-medium text-primary hover:underline">
          {isFirstUser ? "Register first admin" : "Request an account"}
        </Link>
      </p>
    </div>
  );
}
