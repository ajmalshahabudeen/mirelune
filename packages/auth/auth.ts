import { prisma } from "@workspace/db";
import { sendEmail } from "@workspace/mail";
import { expo } from "@better-auth/expo";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import {
  admin,
  emailOTP,
  haveIBeenPwned,
  lastLoginMethod,
  organization,
  twoFactor,
  username,
} from "better-auth/plugins";

const hasGoogleOAuth =
  Boolean(process.env.GOOGLE_CLIENT_ID?.trim()) &&
  Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim());

const adminPort = process.env.PORT || process.env.ADMIN_PORT || "38466";
const adminUrl = process.env.BETTER_AUTH_URL?.trim();

const rfc1918LanHosts = [
  `10.*.*.*:${adminPort}`,
  `192.168.*.*:${adminPort}`,
  ...Array.from({ length: 16 }, (_, idx) => `172.${16 + idx}.*.*:${adminPort}`),
  `*.local:${adminPort}`,
];

const webTrustedOrigins = [
  `http://localhost:${adminPort}`,
  `http://127.0.0.1:${adminPort}`,
  "http://*.kiri.local",
  "https://*.kiri.local",
  ...(adminUrl ? [new URL(adminUrl).origin] : []),
];

const lanTrustedOrigins = rfc1918LanHosts.map((host) => `http://${host}`);

const mobileTrustedOrigins = [
  "mirelune://",
  "mirelune://**",
  "exp://",
  "exp://**",
  "exps://**",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
];

const trustedOrigins = [
  ...webTrustedOrigins,
  ...lanTrustedOrigins,
  ...mobileTrustedOrigins,
];

const allowedHosts = [
  ...new Set([
    ...webTrustedOrigins.map((origin) => new URL(origin).host),
    `*.kiri.local:${adminPort}`,
    ...rfc1918LanHosts,
  ]),
];

function hasMobileHeaders(headers?: Headers | null): boolean {
  if (!headers) return false;
  if (headers.get("x-mirelune-client") === "mobile") {
    return true;
  }
  const expoOrigin = headers.get("expo-origin")?.trim().toLowerCase() ?? "";
  return (
    expoOrigin.startsWith("mirelune://") ||
    expoOrigin.startsWith("exp://") ||
    expoOrigin.startsWith("exps://")
  );
}

async function isMobileAuthContext(
  ctx?: { headers?: Headers | null } | null,
): Promise<boolean> {
  if (hasMobileHeaders(ctx?.headers)) {
    return true;
  }
  try {
    const oauthState = await getOAuthState<{
      serverContext?: { clientApp?: string };
    }>();
    return oauthState?.serverContext?.clientApp === "mirelune-mobile";
  } catch {
    return false;
  }
}

export const auth = betterAuth({
  appName: "Mirelune",
  baseURL: {
    allowedHosts,
  },
  advanced: { trustedProxyHeaders: true },
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
    // Keep autoSignIn off so subsequent non-first admin web sign-ups stay pending approval.
    autoSignIn: false,
  },
  ...(hasGoogleOAuth
    ? {
        socialProviders: {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID as string,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
          },
        },
      }
    : {}),
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/social" && hasMobileHeaders(ctx.headers)) {
        await addOAuthServerContext({ clientApp: "mirelune-mobile" });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user, ctx) => {
          if (ctx?.path?.startsWith("/admin/")) {
            return { data: user };
          }

          if (await isMobileAuthContext(ctx)) {
            return {
              data: {
                ...user,
                role: "user",
                banned: false,
                banReason: null,
              },
            };
          }

          const existingUsers = await prisma.user.count();
          if (existingUsers === 0) {
            return {
              data: {
                ...user,
                role: "admin",
                banned: false,
                banReason: null,
                emailVerified: true,
              },
            };
          }

          return {
            data: {
              ...user,
              role: "user",
              banned: true,
              banReason: "Pending admin approval",
            },
          };
        },
      },
    },
    session: {
      create: {
        before: async (session, ctx) => {
          const dbUser = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { role: true, banned: true, banReason: true },
          });
          if (!dbUser) {
            throw new APIError("UNAUTHORIZED", {
              message: "Account not found.",
            });
          }
          if (dbUser.banned) {
            throw new APIError("FORBIDDEN", {
              message:
                dbUser.banReason ||
                "Your account is pending administrator approval.",
            });
          }
          const isMobile = await isMobileAuthContext(ctx);
          if (!isMobile && dbUser.role !== "admin") {
            throw new APIError("FORBIDDEN", {
              message:
                "Administrator role is required to access Mirelune Admin.",
            });
          }
        },
      },
    },
  },
  plugins: [
    expo(),
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
      bannedUserMessage:
        "Your account is pending administrator approval or has been suspended.",
    }),
    passkey(),
    username(),
    organization(),
    twoFactor({
      otpOptions: {
        async sendOTP({ user, otp }) {
          await sendEmail({
            to: user.email,
            subject: "Mirelune - Two-Factor Security Code",
            html: `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0c10; color: #e0e6ed; padding: 40px 20px; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #1f2833;">
                <div style="text-align: center; margin-bottom: 28px;">
                  <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0 0 8px 0; letter-spacing: 0.5px;">Two-Factor Verification</h1>
                  <p style="color: #94a3b8; font-size: 14px; margin: 0;">Use the one-time security code below to complete your login:</p>
                </div>
                <div style="background: linear-gradient(135deg, #12141a, #1a1d26); border: 1px solid #2a3142; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
                  <span style="font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #ffffff; font-family: monospace;">${otp}</span>
                </div>
                <p style="color: #64748b; font-size: 12px; text-align: center; margin: 20px 0 0 0;">
                  This code expires in 5 minutes. Never share this code with anyone.
                </p>
              </div>
            `,
            text: `Your Mirelune two-factor authentication code is: ${otp}. It will expire in 5 minutes.`,
          });
        },
      },
    }),
    lastLoginMethod(),
    haveIBeenPwned(),
    emailOTP({
      async sendVerificationOTP({ email, otp, type }) {
        let subject = "Mirelune - Verification Code";
        let title = "Your Verification Code";
        let purpose = "complete your verification";
        if (type === "sign-in") {
          subject = "Mirelune - Sign-In Code";
          title = "Sign-In Verification";
          purpose = "sign in to your Mirelune account";
        } else if (type === "email-verification") {
          subject = "Mirelune - Verify Your Email";
          title = "Email Verification";
          purpose = "verify your email address";
        } else if (type === "forget-password") {
          subject = "Mirelune - Password Reset Code";
          title = "Password Reset Request";
          purpose = "reset your password";
        }

        await sendEmail({
          to: email,
          subject,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0c10; color: #e0e6ed; padding: 40px 20px; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #1f2833;">
              <div style="text-align: center; margin-bottom: 28px;">
                <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0 0 8px 0; letter-spacing: 0.5px;">${title}</h1>
                <p style="color: #94a3b8; font-size: 14px; margin: 0;">Use the single-use OTP below to ${purpose}:</p>
              </div>
              <div style="background: linear-gradient(135deg, #12141a, #1a1d26); border: 1px solid #2a3142; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
                <span style="font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #ffffff; font-family: monospace;">${otp}</span>
              </div>
              <p style="color: #64748b; font-size: 12px; text-align: center; margin: 20px 0 0 0;">
                This code expires in 5 minutes. If you did not request this code, please safely ignore this email.
              </p>
            </div>
          `,
          text: `Your Mirelune verification code is: ${otp}. It will expire in 5 minutes.`,
        });
      },
    }),
    nextCookies(),
  ],
});
