"use client";

import { useState } from "react";
import {
  CheckCircleIcon,
  KeyIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { authClient } from "@workspace/auth/client";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { MireluneLogo } from "@/components/mirelune-logo";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@workspace/ui/components/code-block";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@workspace/ui/components/item";
import { Kbd } from "@workspace/ui/components/kbd";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@workspace/ui/components/input-otp";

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
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 text-foreground">
      <header className="flex items-start gap-3.5 border-b border-border pb-6">
        <MireluneLogo size="lg" className="hidden sm:inline-flex" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            Account Security
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Security &amp; Authentication
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your administrator password, WebAuthn passkeys, and two-factor authentication.
          </p>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Change Password</CardTitle>
          <CardDescription>
            Updating your password automatically revokes all other active sessions.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {pwError ? (
            <Alert variant="destructive">
              <XCircleIcon />
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>{pwError}</AlertDescription>
            </Alert>
          ) : null}
          {pwMsg ? (
            <Alert>
              <CheckCircleIcon className="text-primary" />
              <AlertTitle>Password Changed</AlertTitle>
              <AlertDescription>{pwMsg}</AlertDescription>
            </Alert>
          ) : null}
          <form
            onSubmit={handleChangePassword}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <Field>
              <FieldLabel htmlFor="sec-current-password">
                Current Password
              </FieldLabel>
              <Input
                id="sec-current-password"
                type="password"
                required
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="sec-new-password">New Password</FieldLabel>
              <Input
                id="sec-new-password"
                type="password"
                required
                minLength={8}
                placeholder="New password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Button type="submit">Update Password</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <KeyIcon className="text-primary" />
            Passkeys (WebAuthn)
          </CardTitle>
          <CardDescription>
            Register hardware keys, Touch ID, or Windows Hello for passwordless sign-in.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {passkeyError ? (
            <Alert variant="destructive">
              <XCircleIcon />
              <AlertDescription>{passkeyError}</AlertDescription>
            </Alert>
          ) : null}
          {passkeyMsg ? (
            <Alert>
              <CheckCircleIcon className="text-primary" />
              <AlertDescription>{passkeyMsg}</AlertDescription>
            </Alert>
          ) : null}
          <form
            onSubmit={handleAddPasskey}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <Field className="flex-1">
              <FieldLabel htmlFor="sec-passkey-label">Device Label</FieldLabel>
              <Input
                id="sec-passkey-label"
                type="text"
                value={passkeyName}
                onChange={(e) => setPasskeyName(e.target.value)}
                placeholder="Device label"
              />
            </Field>
            <Button type="submit" variant="outline">
              <KeyIcon />
              Register Passkey
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheckIcon className="text-primary" />
            Two-Factor Authentication (2FA)
          </CardTitle>
          <CardDescription>
            Require a TOTP authenticator or email OTP code during administrator sign-in.
          </CardDescription>
          <CardAction>
            <Badge variant={twoFactorEnabled ? "default" : "secondary"}>
              {twoFactorEnabled ? "Enabled" : "Disabled"}
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {twoFactorError ? (
            <Alert variant="destructive">
              <XCircleIcon />
              <AlertDescription>{twoFactorError}</AlertDescription>
            </Alert>
          ) : null}
          {twoFactorMsg ? (
            <Alert>
              <CheckCircleIcon className="text-primary" />
              <AlertDescription>{twoFactorMsg}</AlertDescription>
            </Alert>
          ) : null}

          {!twoFactorEnabled && !totpUri ? (
            <form
              onSubmit={handleEnableTwoFactor}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <Field className="flex-1">
                <FieldLabel htmlFor="sec-enable-2fa-password">
                  Confirm Password
                </FieldLabel>
                <Input
                  id="sec-enable-2fa-password"
                  type="password"
                  required
                  placeholder="Confirm your password"
                  value={twoFactorPassword}
                  onChange={(e) => setTwoFactorPassword(e.target.value)}
                />
              </Field>
              <Button type="submit">Enable 2FA</Button>
            </form>
          ) : null}

          {totpUri ? (
            <Item variant="muted" className="flex-col items-stretch gap-3">
              <ItemContent className="w-full gap-3">
                <CodeBlock size="sm">
                  <CodeBlockHeader>
                    <CodeBlockTitle>
                      TOTP Setup URI (add to your authenticator app)
                    </CodeBlockTitle>
                    <CodeBlockActions>
                      <CodeBlockCopyButton value={totpUri} />
                    </CodeBlockActions>
                  </CodeBlockHeader>
                  <CodeBlockContent wrap>{totpUri}</CodeBlockContent>
                </CodeBlock>

                {backupCodes.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <ItemTitle>Backup Codes (save securely)</ItemTitle>
                    <ItemDescription className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {backupCodes.map((code) => (
                        <Kbd key={code} className="w-full justify-start font-mono">
                          {code}
                        </Kbd>
                      ))}
                    </ItemDescription>
                  </div>
                ) : null}

                <form
                  onSubmit={handleVerifyTotpSetup}
                  className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center"
                >
                  <InputOTP
                    maxLength={6}
                    value={totpCode}
                    onChange={(val) => setTotpCode(val.replace(/\D/g, ""))}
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
                  <Button type="submit">Confirm 2FA</Button>
                </form>
              </ItemContent>
            </Item>
          ) : null}

          {twoFactorEnabled ? (
            <form
              onSubmit={handleDisableTwoFactor}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <Field className="flex-1">
                <FieldLabel htmlFor="sec-disable-2fa-password">
                  Confirm Password
                </FieldLabel>
                <Input
                  id="sec-disable-2fa-password"
                  type="password"
                  required
                  placeholder="Confirm password to disable 2FA"
                  value={twoFactorPassword}
                  onChange={(e) => setTwoFactorPassword(e.target.value)}
                />
              </Field>
              <Button type="submit" variant="destructive">
                Disable 2FA
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
