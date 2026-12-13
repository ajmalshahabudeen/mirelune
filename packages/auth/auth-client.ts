import { createAuthClient } from "better-auth/react" // make sure to import from better-auth/react
import {
  adminClient,
  usernameClient,
  emailOTPClient,
  organizationClient,
  twoFactorClient,
  lastLoginMethodClient,
} from "better-auth/client/plugins"
import { passkeyClient } from "@better-auth/passkey/client"

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL,
  plugins: [
    adminClient(),
    usernameClient(),
    organizationClient(),
    emailOTPClient(),
    passkeyClient(),
    twoFactorClient(),
    lastLoginMethodClient(),
  ],
})
