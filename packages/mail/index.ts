import nodemailer from "nodemailer";
import * as dotenv from "dotenv";
import * as path from "path";

// Load env vars safely supporting build-time bundlers
const dir = typeof import.meta !== "undefined" && import.meta.dirname ? import.meta.dirname : "";
if (dir) {
  dotenv.config({ path: path.resolve(dir, ".env") });
} else {
  dotenv.config();
}

export const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.hostinger.com",
  port: Number(process.env.SMTP_PORT) || 465,
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER || "no-reply@hashcovet.shop",
    pass: process.env.SMTP_PASSWORD || "Response@Covet@W3b",
  },
});

export async function sendEmail({
  to,
  subject,
  html,
  text,
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}) {
  const from = process.env.SMTP_FROM || `"Fashyva Maison" <no-reply@hashcovet.shop>`;
  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text,
  });
  return info;
}