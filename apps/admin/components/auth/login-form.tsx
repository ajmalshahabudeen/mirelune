"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@workspace/auth/client";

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
      const res = await authClient.twoFactor.verifyTotp({
        code: twoFactorCode.trim(),
      });
      if (res.error) {
        const otpFallback = await authClient.twoFactor.verifyOtp({
          code: twoFactorCode.trim(),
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
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-emerald-200">
          <p className="font-semibold">Initial setup required</p>
          <p className="mt-1 text-emerald-300/85">
            No users exist yet. Register the first account to become the Mirelune Administrator.
          </p>
          <Link
            href="/register"
            className="mt-3 inline-block rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            Create First Admin Account
          </Link>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      {infoMsg ? (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-200">
          {infoMsg}
        </div>
      ) : null}

      {twoFactorRequired ? (
        <form onSubmit={handleVerifyTwoFactor} className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              6-Digit Authenticator or Email Code
            </label>
            <input
              type="text"
              required
              value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)}
              placeholder="123456"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm tracking-widest text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? "Verifying..." : "Verify & Enter Dashboard"}
          </button>
          <button
            type="button"
            onClick={handleSendEmailTwoFactorOtp}
            className="text-xs font-medium text-emerald-400 hover:underline"
          >
            Send 2FA code to email instead
          </button>
        </form>
      ) : (
        <form onSubmit={handlePasswordSignIn} className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Email or Username
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@example.com or username"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-300">Password</label>
              <Link
                href="/forgot-password"
                className="text-xs text-emerald-400 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? "Signing in..." : "Sign In"}
          </button>
        </form>
      )}

      {!twoFactorRequired ? (
        <div className="flex flex-col gap-2.5 border-t border-zinc-800 pt-4">
          <button
            type="button"
            disabled={submitting}
            onClick={handlePasskeySignIn}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
          >
            Sign in with Passkey
          </button>

          {hasGoogleOAuth ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
            >
              Continue with Google
            </button>
          ) : null}
        </div>
      ) : null}

      <p className="text-center text-xs text-zinc-400">
        {isFirstUser ? "Setting up for the first time? " : "Need admin access? "}
        <Link href="/register" className="font-medium text-emerald-400 hover:underline">
          {isFirstUser ? "Register first admin" : "Request an account"}
        </Link>
      </p>
    </div>
  );
}
