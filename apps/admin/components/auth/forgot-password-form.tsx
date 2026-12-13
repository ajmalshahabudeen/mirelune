"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@workspace/auth/client";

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
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Account Email Address
          </label>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {submitting ? "Sending 6-Digit OTP..." : "Send Reset OTP via Email"}
        </button>
      </form>

      <div className="flex items-center justify-between text-xs text-zinc-400">
        <Link href="/login" className="hover:text-zinc-200">
          Back to Sign In
        </Link>
        <Link href="/reset-password" className="text-emerald-400 hover:underline">
          Already have an OTP?
        </Link>
      </div>
    </div>
  );
}
