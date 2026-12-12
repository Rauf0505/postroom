/**
 * Branded transactional email templates. Plain-text alternatives are always
 * provided; the HTML is table-based with inline styles so it renders in Gmail,
 * Outlook and Apple Mail without an external stylesheet.
 */

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

interface LayoutOptions {
  preheader: string;
  heading: string;
  intro: string;
  code?: string;
  codeLabel?: string;
  expires?: string;
  cta?: { label: string; href: string };
  footnote?: string;
}

export function layout({ preheader, heading, intro, code, codeLabel, expires, cta, footnote }: LayoutOptions): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f5f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f5f8;padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
      <tr><td style="padding:0 8px 20px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="width:34px;height:34px;border-radius:10px;background:#3a4bc8;color:#ffffff;font:700 17px ${FONT};text-align:center;vertical-align:middle;">P</td>
          <td style="padding-left:10px;font:700 19px ${FONT};color:#141926;">Postroom</td>
        </tr></table>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid #dce0e8;border-radius:14px;padding:36px 36px 32px;">
        <h1 style="margin:0 0 10px;font:700 22px/1.3 ${FONT};color:#141926;">${escapeHtml(heading)}</h1>
        <p style="margin:0 0 24px;font:400 15px/1.6 ${FONT};color:#586179;">${intro}</p>
        ${
          code
            ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;"><tr><td align="center" style="background:#f0f2fa;border:1px dashed #c3caea;border-radius:12px;padding:22px 12px;">
          <div style="font:600 11px/1 ${FONT};letter-spacing:2px;text-transform:uppercase;color:#586179;padding-bottom:10px;">${escapeHtml(codeLabel ?? 'Your verification code')}</div>
          <div style="font:700 34px/1.2 ${MONO};letter-spacing:10px;color:#3a4bc8;padding-left:10px;">${escapeHtml(code)}</div>
        </td></tr></table>`
            : ''
        }
        ${expires ? `<p style="margin:0 0 24px;text-align:center;font:400 13px ${FONT};color:#586179;">${escapeHtml(expires)}</p>` : ''}
        ${
          cta
            ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-radius:9px;background:#3a4bc8;">
          <a href="${escapeHtml(cta.href)}" style="display:inline-block;padding:12px 22px;font:600 14px ${FONT};color:#ffffff;text-decoration:none;border-radius:9px;">${escapeHtml(cta.label)}</a>
        </td></tr></table>`
            : ''
        }
        ${
          footnote
            ? `<p style="margin:0;padding-top:20px;border-top:1px solid #eceef3;font:400 13px/1.6 ${FONT};color:#586179;">${footnote}</p>`
            : ''
        }
      </td></tr>
      <tr><td style="padding:20px 8px 0;font:400 12px/1.6 ${FONT};color:#8a92a6;text-align:center;">
        Postroom · social media management for agencies<br>
        This is an automated message, replies are not monitored.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

export function verificationEmail({ name, code }: { name: string; code: string }): EmailContent {
  const safeName = escapeHtml(name);
  return {
    subject: `Your Postroom verification code: ${code}`,
    text: `Hi ${name},\n\nYour Postroom verification code is ${code}.\n\nIt expires in 10 minutes. If you did not create an account, ignore this email.`,
    html: layout({
      preheader: `Your verification code is ${code}`,
      heading: 'Verify your email',
      intro: `Hi ${safeName}, enter this code to finish setting up your Postroom account.`,
      code,
      codeLabel: 'Verification code',
      expires: 'This code expires in 10 minutes.',
      footnote: 'If you did not create a Postroom account, you can safely ignore this email.',
    }),
  };
}

export function passwordResetEmail({ name, code }: { name: string; code: string }): EmailContent {
  const safeName = escapeHtml(name);
  return {
    subject: `Your Postroom password reset code: ${code}`,
    text: `Hi ${name},\n\nYour Postroom password reset code is ${code}.\n\nIt expires in 10 minutes. If you did not request a reset, ignore this email - your password is unchanged.`,
    html: layout({
      preheader: `Your password reset code is ${code}`,
      heading: 'Reset your password',
      intro: `Hi ${safeName}, use this code to choose a new password. All other sessions will be signed out once it is changed.`,
      code,
      codeLabel: 'Password reset code',
      expires: 'This code expires in 10 minutes.',
      footnote: 'If you did not request a password reset, you can safely ignore this email - your password stays unchanged.',
    }),
  };
}

export function invitationEmail({
  workspaceName,
  role,
  link,
}: {
  workspaceName: string;
  role: string;
  link: string;
}): EmailContent {
  const safeWorkspace = escapeHtml(workspaceName);
  return {
    subject: `You are invited to ${workspaceName} on Postroom`,
    text: `You have been invited to join ${workspaceName} on Postroom as ${role}.\n\nAccept the invitation: ${link}\n\nThis invitation expires in 7 days.`,
    html: layout({
      preheader: `Join ${workspaceName} on Postroom`,
      heading: `Join ${safeWorkspace}`,
      intro: `You have been invited to Postroom as <strong>${escapeHtml(role.toLowerCase())}</strong>. Accept the invitation to set your password and start collaborating.`,
      cta: { label: 'Accept invitation', href: link },
      footnote: 'This invitation expires in 7 days. If you were not expecting it, ignore this email.',
    }),
  };
}
