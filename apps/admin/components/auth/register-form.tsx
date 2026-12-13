"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@workspace/auth/client";

export function RegisterForm({ isFirstUser }: { isFirstUser: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = name.trim();
      const cleanUsername = username.trim();

      const signUpRes = await authClient.signUp.email({
        name: cleanName,
        email: cleanEmail,
        password,
        ...(cleanUsername ? { username: cleanUsername } : {}),
      });

      if (signUpRes.error) {
        setErrorMsg(signUpRes.error.message || "Registration failed.");
        return;
      }

      const createdUser = signUpRes.data?.user as
        | { role?: string; banned?: boolean }
        | undefined;

      if (createdUser?.role === "admin" && !createdUser?.banned) {
        const signInRes = await authClient.signIn.email({
          email: cleanEmail,
          password,
        });
        if (signInRes.error) {
          router.push("/login");
          return;
        }
        router.push("/dashboard");
        router.refresh();
        return;
      }

      setPendingApproval(true);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Registration failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (pendingApproval) {
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-amber-200">
          <p className="font-semibold">Account pending administrator approval</p>
          <p className="mt-1.5 text-xs leading-relaxed text-amber-200/85">
            Your registration has been saved, but an existing Mirelune administrator must approve
            your account and grant the <code className="rounded bg-black/30 px-1">admin</code> role
            in <code className="rounded bg-black/30 px-1">/dashboard/users</code> before you can
            sign in.
          </p>
        </div>
        <Link
          href="/login"
          className="w-full rounded-lg bg-zinc-800 px-4 py-2.5 text-center text-sm font-medium text-white hover:bg-zinc-700"
        >
          Back to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        className={`rounded-xl border p-3.5 text-xs ${
          isFirstUser
            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
            : "border-amber-500/35 bg-amber-500/10 text-amber-200"
        }`}
      >
        {isFirstUser ? (
          <>
            <p className="font-semibold">First-Time Setup</p>
            <p className="mt-1 opacity-90">
              This first account automatically receives the <strong>admin</strong> role and full
              dashboard access.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold">Admin Approval Required</p>
            <p className="mt-1 opacity-90">
              An administrator already exists. New sign-ups stay locked until an admin approves and
              promotes your account.
            </p>
          </>
        )}
      </div>

      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Full Name
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ajmal"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Username <span className="text-zinc-500">(optional)</span>
          </label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="ajmal"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Email Address
          </label>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Password
          </label>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Confirm Password
          </label>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-1 w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {submitting
            ? "Creating account..."
            : isFirstUser
              ? "Create Administrator Account"
              : "Submit Access Request"}
        </button>
      </form>

      <p className="text-center text-xs text-zinc-400">
        Already have an approved account?{" "}
        <Link href="/login" className="font-medium text-emerald-400 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
