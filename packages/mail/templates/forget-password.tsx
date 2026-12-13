import * as React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export function ForgetPasswordEmail({
  name,
  resetLink,
}: {
  name: string;
  resetLink: string;
}) {
  return (
    <Html>
      <Head />
      <Preview>Reset your Taskfortis password</Preview>
      <Body style={main}>
        <Container style={container}>
          <Heading style={h1}>Password Reset Request</Heading>
          <Text style={text}>Hello {name},</Text>
          <Text style={text}>
            We received a request to reset your password for your Taskfortis
            account. Click the button below to set a new password:
          </Text>
          <Section style={btnContainer}>
            <Button style={button} href={resetLink}>
              Reset Password
            </Button>
          </Section>
          <Text style={text}>
            If you did not request this password reset, you can safely ignore
            this email. This link will expire in 24 hours.
          </Text>
          <Text style={footerText}>
            Or copy and paste this URL into your browser:{" "}
            <Link href={resetLink} style={link}>
              {resetLink}
            </Link>
          </Text>
          <Text style={footer}>
            © {new Date().getFullYear()} Taskfortis. All rights reserved.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

// Styling definitions
const main = {
  backgroundColor: "#0d0f14",
  fontFamily:
    '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  padding: "40px 0",
};

const container = {
  backgroundColor: "#171923",
  border: "1px solid #232735",
  borderRadius: "16px",
  margin: "0 auto",
  padding: "40px 30px",
  maxWidth: "560px",
};

const h1 = {
  color: "#f8f9fa",
  fontSize: "24px",
  fontWeight: "700",
  lineHeight: "1.3",
  margin: "0 0 20px 0",
  textAlign: "center" as const,
};

const text = {
  color: "#d1d5db",
  fontSize: "14px",
  lineHeight: "1.6",
  margin: "0 0 16px 0",
};

const btnContainer = {
  textAlign: "center" as const,
  margin: "24px 0",
};

const button = {
  backgroundColor: "#2be275",
  borderRadius: "12px",
  color: "#0d0f14",
  fontSize: "14px",
  fontWeight: "700",
  textDecoration: "none",
  textAlign: "center" as const,
  display: "inline-block",
  padding: "12px 24px",
};

const link = {
  color: "#2be275",
  textDecoration: "underline",
};

const footerText = {
  color: "#8f95a5",
  fontSize: "12px",
  lineHeight: "1.5",
  margin: "20px 0 0 0",
  wordBreak: "break-all" as const,
};

const footer = {
  color: "#64748b",
  fontSize: "11px",
  margin: "30px 0 0 0",
  textAlign: "center" as const,
};
