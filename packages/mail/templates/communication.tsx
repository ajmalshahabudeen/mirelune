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
  isMarketing = true,
  unsubscribeUrl = "https://fashyva.com/account",
}: CommunicationEmailProps) {
  const currentYear = new Date().getFullYear();

  return (
    <Html>
      <Head />
      <Preview>{preheader || subject}</Preview>
      <Body style={mainStyle}>
        <Container style={containerStyle}>
          {/* Header Brand */}
          <Section style={headerStyle}>
            <Text style={logoBrand}>FASHYVA</Text>
            <Text style={subHeaderStyle}>HAUTE COUTURE & LUXURY MAISON</Text>
          </Section>

          <Hr style={dividerStyle} />

          {/* Recipient greeting if available */}
          {recipientName && (
            <Section style={greetingSection}>
              <Text style={greetingText}>Dear {recipientName},</Text>
            </Section>
          )}

          {/* Dynamic Content rendered from Tiptap Rich-Text */}
          <Section style={contentSection}>
            <div
              style={contentHtmlWrapper}
              dangerouslySetInnerHTML={{ __html: contentHtml }}
            />
          </Section>

          <Hr style={dividerStyle} />

          {/* Tailored Footer: Legal vs Marketing */}
          <Section style={footerSection}>
            {isMarketing ? (
              <Text style={footerNotice}>
                You received this transmission because your email is registered for Fashyva Atelier updates, seasonal arrivals, and private concierge announcements.
                {" "}
                <Link href={unsubscribeUrl} style={footerLink}>
                  Manage Preferences or Unsubscribe
                </Link>
              </Text>
            ) : (
              <Text style={footerNotice}>
                <strong>Statutory Notice:</strong> This critical operational, service, or terms communication is dispatched pursuant to Section 8 of Fashyva's Terms & Conditions. Because this notification relates directly to your account security, contractual orders, or legal terms, unsubscribe is not applicable.
              </Text>
            )}

            <Text style={footerLegal}>
              © {currentYear} Fashyva Luxury Atelier & Maison. All rights reserved.
              <br />
              Via Montenapoleone, Milan · Fifth Avenue, New York · Place Vendôme, Paris
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

// Styling definitions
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
