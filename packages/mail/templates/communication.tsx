import * as React from "react";
import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export interface CommunicationEmailProps {
  subject: string;
  preheader?: string;
  recipientName?: string;
  contentHtml: string;
  isMarketing?: boolean;
  unsubscribeUrl?: string;
}

export function CommunicationEmail({
  subject,
  preheader,
  recipientName,
  contentHtml,
  isMarketing = false,
  unsubscribeUrl = "http://localhost:38466/dashboard",
}: CommunicationEmailProps) {
  const currentYear = new Date().getFullYear();

  return (
    <Html>
      <Head />
      <Preview>{preheader || subject}</Preview>
      <Body style={mainStyle}>
        <Container style={containerStyle}>
          <Section style={headerStyle}>
            <Text style={logoBrand}>MIRELUNE</Text>
            <Text style={subHeaderStyle}>A REFLECTION OF SOUND</Text>
          </Section>

          <Hr style={dividerStyle} />

          {recipientName && (
            <Section style={greetingSection}>
              <Text style={greetingText}>Hello {recipientName},</Text>
            </Section>
          )}

          <Section style={contentSection}>
            <div
              style={contentHtmlWrapper}
              dangerouslySetInnerHTML={{ __html: contentHtml }}
            />
          </Section>

          <Hr style={dividerStyle} />

          <Section style={footerSection}>
            {isMarketing ? (
              <Text style={footerNotice}>
                You received this message from your self-hosted Mirelune music server.{" "}
                <Link href={unsubscribeUrl} style={footerLink}>
                  Manage Preferences
                </Link>
              </Text>
            ) : (
              <Text style={footerNotice}>
                This security or administrative notification relates directly to your Mirelune account.
              </Text>
            )}

            <Text style={footerLegal}>
              © {currentYear} Mirelune. Self-hosted music server &amp; player.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const mainStyle: React.CSSProperties = {
  backgroundColor: "#09090b",
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  margin: 0,
  padding: "40px 16px",
};

const containerStyle: React.CSSProperties = {
  backgroundColor: "#121215",
  border: "1px solid #27272a",
  borderRadius: "20px",
  margin: "0 auto",
  maxWidth: "600px",
  padding: "36px 32px",
  boxShadow: "0 20px 40px -15px rgba(0, 0, 0, 0.7)",
};

const headerStyle: React.CSSProperties = {
  textAlign: "center",
  paddingBottom: "12px",
};

const logoBrand: React.CSSProperties = {
  color: "#ffffff",
  fontSize: "26px",
  fontWeight: "800",
  letterSpacing: "0.25em",
  margin: "0 0 4px 0",
  textTransform: "uppercase",
};

const subHeaderStyle: React.CSSProperties = {
  color: "#a1a1aa",
  fontSize: "10px",
  fontWeight: "600",
  letterSpacing: "0.2em",
  margin: "0",
  textTransform: "uppercase",
};

const dividerStyle: React.CSSProperties = {
  borderColor: "#27272a",
  margin: "24px 0",
};

const greetingSection: React.CSSProperties = {
  marginBottom: "16px",
};

const greetingText: React.CSSProperties = {
  color: "#f4f4f5",
  fontSize: "15px",
  fontWeight: "600",
  margin: "0",
};

const contentSection: React.CSSProperties = {
  padding: "8px 0",
};

const contentHtmlWrapper: React.CSSProperties = {
  color: "#d4d4d8",
  fontSize: "14px",
  lineHeight: "1.7",
};

const footerSection: React.CSSProperties = {
  textAlign: "center",
  paddingTop: "4px",
};

const footerNotice: React.CSSProperties = {
  color: "#71717a",
  fontSize: "11px",
  lineHeight: "1.5",
  margin: "0 0 12px 0",
};

const footerLink: React.CSSProperties = {
  color: "#d4d4d8",
  textDecoration: "underline",
};

const footerLegal: React.CSSProperties = {
  color: "#52525b",
  fontSize: "10px",
  lineHeight: "1.6",
  margin: "0",
};
