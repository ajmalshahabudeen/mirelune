"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { InfoIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";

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
        <Alert>
          <WarningIcon className="text-primary" />
          <AlertTitle>Account pending administrator approval</AlertTitle>
          <AlertDescription>
            Your registration has been saved, but an existing Mirelune administrator must approve
            your account and grant the <code className="rounded bg-muted px-1">admin</code> role in{" "}
            <code className="rounded bg-muted px-1">/dashboard/users</code> before you can sign in.
          </AlertDescription>
        </Alert>
        <Link
          href="/login"
          className={buttonVariants({ variant: "secondary", className: "w-full" })}
        >
          Back to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Alert className={isFirstUser ? "border-primary/35 bg-primary/5" : undefined}>
        {isFirstUser ? <InfoIcon className="text-primary" /> : <WarningIcon className="text-primary" />}
        <AlertTitle>
          {isFirstUser ? "First-Time Setup" : "Admin Approval Required"}
        </AlertTitle>
        <AlertDescription>
          {isFirstUser
            ? "This first account automatically receives the admin role and full dashboard access."
            : "An administrator already exists. New sign-ups stay locked until an admin approves and promotes your account."}
        </AlertDescription>
      </Alert>

      {errorMsg ? (
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>Registration Failed</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <Field>
          <FieldLabel htmlFor="register-name">Full Name</FieldLabel>
          <Input
            id="register-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="register-username">
            Username <span className="text-muted-foreground font-normal">(optional)</span>
          </FieldLabel>
          <Input
            id="register-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="alex"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="register-email">Email Address</FieldLabel>
          <Input
            id="register-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="register-password">Password</FieldLabel>
          <Input
            id="register-password"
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
          <FieldLabel htmlFor="register-confirm-password">Confirm Password</FieldLabel>
          <Input
            id="register-confirm-password"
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
          {submitting
            ? "Creating account..."
            : isFirstUser
              ? "Create Administrator Account"
              : "Submit Access Request"}
        </Button>
      </form>

      <p className="text-center text-xs text-muted-foreground">
        Already have an approved account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
