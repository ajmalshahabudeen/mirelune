import { createAuthClient } from "better-auth/react";
import {
  adminClient,
  emailOTPClient,
  lastLoginMethodClient,
  organizationClient,
  twoFactorClient,
  usernameClient,
} from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";

function resolveAuthBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_BETTER_AUTH_URL || "http://localhost:38466";
}

export const authClient = createAuthClient({
  baseURL: resolveAuthBaseUrl(),
  plugins: [
    adminClient(),
    usernameClient(),
    organizationClient(),
    emailOTPClient(),
    passkeyClient(),
    twoFactorClient(),
    lastLoginMethodClient(),
  ],
});
