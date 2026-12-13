import nodemailer from "nodemailer";
import * as dotenv from "dotenv";
import * as path from "path";

// Load package-local .env only as a fallback when runtime env vars aren't already present
const dir =
  typeof import.meta !== "undefined" && import.meta.dirname
    ? import.meta.dirname
    : "";
if (dir) {
  dotenv.config({ path: path.resolve(dir, ".env") });
} else {
  dotenv.config();
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  const from =
    process.env.SMTP_FROM?.trim() ||
    (user ? `"Mirelune" <${user}>` : "Mirelune <noreply@mirelune.local>");

  if (!host || !user || !pass) {
    throw new Error(
      "SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.",
    );
  }

  return { host, port, secure: port === 465, user, pass, from };
}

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
  const cfg = getSmtpConfig();
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  return transporter.sendMail({
    from: cfg.from,
    to,
    subject,
    html,
    text,
  });
}
