"use client";

import { useState } from "react";
import { authClient } from "@workspace/auth/client";

export function SecuritySettings({
  twoFactorEnabled: initialTwoFactor,
}: {
  twoFactorEnabled: boolean;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const [passkeyName, setPasskeyName] = useState("Mirelune Admin Passkey");
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  const [twoFactorEnabled, setTwoFactorEnabled] = useState(initialTwoFactor);
  const [twoFactorPassword, setTwoFactorPassword] = useState("");
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [totpCode, setTotpCode] = useState("");
  const [twoFactorMsg, setTwoFactorMsg] = useState<string | null>(null);
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    setPwError(null);
    const res = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    if (res.error) {
      setPwError(res.error.message || "Failed to update password.");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setPwMsg("Password updated and other sessions revoked.");
  }

  async function handleAddPasskey(e: React.FormEvent) {
    e.preventDefault();
    setPasskeyMsg(null);
    setPasskeyError(null);
    const res = await authClient.passkey.addPasskey({
      name: passkeyName.trim() || "Mirelune Admin Passkey",
    });
    if (res?.error) {
      setPasskeyError(res.error.message || "Passkey registration failed.");
      return;
    }
    setPasskeyMsg("Passkey registered to your admin account.");
  }

  async function handleEnableTwoFactor(e: React.FormEvent) {
    e.preventDefault();
    setTwoFactorMsg(null);
    setTwoFactorError(null);
    const res = await authClient.twoFactor.enable({
      password: twoFactorPassword,
    });
    if (res.error) {
      setTwoFactorError(res.error.message || "Could not enable 2FA.");
      return;
    }
    if (res.data && "totpURI" in res.data) {
      setTotpUri(res.data.totpURI);
      setBackupCodes(res.data.backupCodes);
    }
    setTwoFactorPassword("");
    setTwoFactorMsg("Scan or import the TOTP URI, then verify your 6-digit code.");
  }

  async function handleVerifyTotpSetup(e: React.FormEvent) {
    e.preventDefault();
    setTwoFactorMsg(null);
    setTwoFactorError(null);
    const res = await authClient.twoFactor.verifyTotp({
      code: totpCode.trim(),
    });
    if (res.error) {
      setTwoFactorError(res.error.message || "Invalid TOTP verification code.");
      return;
    }
    setTwoFactorEnabled(true);
    setTotpUri(null);
    setTotpCode("");
    setTwoFactorMsg("Two-factor authentication is now active.");
  }

  async function handleDisableTwoFactor(e: React.FormEvent) {
    e.preventDefault();
    setTwoFactorMsg(null);
    setTwoFactorError(null);
    const res = await authClient.twoFactor.disable({
      password: twoFactorPassword,
    });
    if (res.error) {
      setTwoFactorError(res.error.message || "Could not disable 2FA.");
      return;
    }
    setTwoFactorEnabled(false);
    setTwoFactorPassword("");
    setBackupCodes([]);
    setTwoFactorMsg("Two-factor authentication has been disabled.");
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10">
      <header className="border-b border-zinc-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
          Account Security
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">
          Security &amp; Authentication
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Manage your administrator password, WebAuthn passkeys, and two-factor authentication.
        </p>
      </header>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">Change Password</h2>
        {pwError ? <p className="mt-2 text-xs text-rose-300">{pwError}</p> : null}
        {pwMsg ? <p className="mt-2 text-xs text-emerald-300">{pwMsg}</p> : null}
        <form onSubmit={handleChangePassword} className="mt-4 grid gap-3 sm:grid-cols-3">
          <input
            type="password"
            required
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            Update Password
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">Passkeys (WebAuthn)</h2>
        {passkeyError ? <p className="mt-2 text-xs text-rose-300">{passkeyError}</p> : null}
        {passkeyMsg ? <p className="mt-2 text-xs text-emerald-300">{passkeyMsg}</p> : null}
        <form onSubmit={handleAddPasskey} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={passkeyName}
            onChange={(e) => setPasskeyName(e.target.value)}
            placeholder="Device label"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
          <button
            type="submit"
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            Register Passkey
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Two-Factor Authentication (2FA)</h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              twoFactorEnabled
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-zinc-800 text-zinc-400"
            }`}
          >
            {twoFactorEnabled ? "Enabled" : "Disabled"}
          </span>
        </div>

        {twoFactorError ? <p className="mt-2 text-xs text-rose-300">{twoFactorError}</p> : null}
        {twoFactorMsg ? <p className="mt-2 text-xs text-emerald-300">{twoFactorMsg}</p> : null}

        {!twoFactorEnabled && !totpUri ? (
          <form onSubmit={handleEnableTwoFactor} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              type="password"
              required
              placeholder="Confirm your password"
              value={twoFactorPassword}
              onChange={(e) => setTwoFactorPassword(e.target.value)}
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Enable 2FA
            </button>
          </form>
        ) : null}

        {totpUri ? (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs">
            <p className="font-medium text-zinc-300">TOTP Setup URI (add to your authenticator app):</p>
            <code className="break-all rounded bg-black/50 p-2 font-mono text-emerald-300">
              {totpUri}
            </code>
            {backupCodes.length > 0 ? (
              <div>
                <p className="mb-1 font-medium text-zinc-300">Backup Codes (save securely):</p>
                <div className="grid grid-cols-2 gap-1 font-mono text-zinc-400 sm:grid-cols-4">
                  {backupCodes.map((code) => (
                    <span key={code}>{code}</span>
                  ))}
                </div>
              </div>
            ) : null}
            <form onSubmit={handleVerifyTotpSetup} className="mt-2 flex gap-2">
              <input
                type="text"
                required
                placeholder="Enter 6-digit code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-zinc-950"
              >
                Confirm 2FA
              </button>
            </form>
          </div>
        ) : null}

        {twoFactorEnabled ? (
          <form onSubmit={handleDisableTwoFactor} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              type="password"
              required
              placeholder="Confirm password to disable 2FA"
              value={twoFactorPassword}
              onChange={(e) => setTwoFactorPassword(e.target.value)}
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="rounded-lg border border-rose-500/40 px-4 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/10"
            >
              Disable 2FA
            </button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
