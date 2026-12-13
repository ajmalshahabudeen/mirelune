import { prisma } from "@workspace/db"
import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import {
  admin,
  username,
  emailOTP,
  organization,
  twoFactor,
  lastLoginMethod,
  haveIBeenPwned,
} from "better-auth/plugins"
import { passkey } from "@better-auth/passkey"
import { sendEmail } from "@workspace/mail"

export const auth = betterAuth({
  appName: "Mirelune",
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },
  plugins: [
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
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
        let subject = "Mirelune - Verification Code"
        let title = "Your Verification Code"
        let purpose = "complete your verification"
        if (type === "sign-in") {
          subject = "Mirelune - Sign-In Code"
          title = "Sign-In Verification"
          purpose = "sign in to your Mirelune account"
        } else if (type === "email-verification") {
          subject = "Mirelune - Verify Your Email"
          title = "Email Verification"
          purpose = "verify your email address"
        } else if (type === "forget-password") {
          subject = "Mirelune - Password Reset Code"
          title = "Password Reset Request"
          purpose = "reset your password"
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
        })
      },
    }),
  ],
})
