import React from "react";
import { CommunicationEmail, type CommunicationEmailProps } from "./templates/communication";
import { ForgetPasswordEmail } from "./templates/forget-password";
import { OrgInviteEmail } from "./templates/org-invite";
import { WorkspaceInviteEmail } from "./templates/workspace-invite";

const DOCTYPE = '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">\n';

export async function renderEmail(element: React.ReactElement): Promise<string> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = renderToStaticMarkup(element);
  return `${DOCTYPE}${html.replace(/<!DOCTYPE.*?>/i, "")}`;
}

export async function renderForgetPasswordEmail(name: string, resetLink: string) {
  return renderEmail(React.createElement(ForgetPasswordEmail, { name, resetLink }));
}

export async function renderOrgInviteEmail(orgName: string, inviterName: string, inviteLink: string) {
  return renderEmail(React.createElement(OrgInviteEmail, { orgName, inviterName, inviteLink }));
}

export async function renderWorkspaceInviteEmail(workspaceName: string, inviterName: string, inviteLink: string) {
  return renderEmail(React.createElement(WorkspaceInviteEmail, { workspaceName, inviterName, inviteLink }));
}

export async function renderCommunicationEmail(props: CommunicationEmailProps) {
  return renderEmail(React.createElement(CommunicationEmail, props));
}

export type { CommunicationEmailProps };
