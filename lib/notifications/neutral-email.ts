import { ServerClient, Message } from "postmark";

const SAGE_GREEN = "#5B7A52";
const LOGO_PATH = "/Horiztonal%20logo%20translucent.png";

export function appOrigin(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.GMAIL_OAUTH_REDIRECT_URI?.replace(/\/api\/gmail\/oauth\/callback$/, "") ||
    "https://myvow-parenting.vercel.app"
  );
}

/** Keep the verified Postmark address and show MyVow Parenting as the sender name. */
export function notificationFromAddress(
  verifiedAddress = process.env.POSTMARK_FROM_EMAIL
): string {
  const raw = (verifiedAddress ?? "").trim();
  if (!raw) return "";
  const angled = raw.match(/<([^>]+)>/);
  const email = (angled?.[1] ?? raw).trim();
  if (!email) return "";
  return `MyVow Parenting <${email}>`;
}

export function notificationLogoUrl(origin = appOrigin()): string {
  return `${origin.replace(/\/$/, "")}${LOGO_PATH}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function notificationEmailHtml(input: {
  heading: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  footnote: string;
}): string {
  const heading = escapeHtml(input.heading);
  const body = escapeHtml(input.body);
  const buttonLabel = escapeHtml(input.buttonLabel);
  const buttonUrl = escapeHtml(input.buttonUrl);
  const footnote = escapeHtml(input.footnote);
  const logoUrl = escapeHtml(notificationLogoUrl());
  return `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background:#F7F5F1;font-family:Arial,Helvetica,sans-serif;color:#2F2F2F;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F5F1;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 24px 16px;border-bottom:3px solid ${SAGE_GREEN};">
                <img src="${logoUrl}" alt="MyVow Parenting" width="160" style="display:block;width:160px;max-width:100%;height:auto;border:0;" />
              </td>
            </tr>
            <tr>
              <td style="padding:28px 24px 8px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#2F2F2F;">${heading}</h1>
                <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#3D3D3D;">${body}</p>
                <a href="${buttonUrl}" style="display:inline-block;background:${SAGE_GREEN};color:#ffffff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 24px;border-radius:999px;">${buttonLabel}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 24px 28px;">
                <p style="margin:0;font-size:13px;line-height:1.5;color:#6B6B6B;">${footnote}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function sageChatEmailLink(sessionId: string | null | undefined, conversationId?: string | null): string {
  const origin = appOrigin().replace(/\/$/, "");
  const session = (sessionId ?? "").trim();
  if (session) return `${origin}/sage/${encodeURIComponent(session)}`;
  const conversation = (conversationId ?? "").trim();
  if (conversation) {
    return `${origin}/sage/open?conversation_id=${encodeURIComponent(conversation)}`;
  }
  return `${origin}/sage`;
}

export function neutralMessageNotice(deepLink = sageChatEmailLink(null)): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "New message in MyVow Parenting";
  const body = "You have a new message waiting in MyVow Parenting. Open Sage to review it privately.";
  const footnote = "This notice does not include the message text.";
  return {
    subject,
    text: [body, `Open Sage: ${deepLink}`, footnote].join("\n"),
    html: notificationEmailHtml({
      heading: subject,
      body,
      buttonLabel: "Open Sage",
      buttonUrl: deepLink,
      footnote,
    }),
  };
}

export function reconnectNotice(deepLink = `${appOrigin()}/settings`): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Gmail reconnection required";
  const body = "Gmail authorization for MyVow Parenting expired. Reconnect Gmail in Settings to resume synchronization.";
  const footnote = "This notice does not include message text.";
  return {
    subject,
    text: [body, `Open Settings: ${deepLink}`, footnote].join("\n"),
    html: notificationEmailHtml({
      heading: subject,
      body,
      buttonLabel: "Open Settings",
      buttonUrl: deepLink,
      footnote,
    }),
  };
}

export async function sendNotificationEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
  send?: (message: { from: string; to: string; subject: string; text: string; html: string }) => Promise<void>;
}): Promise<{ sent: boolean; reason: string | null }> {
  const to = input.to.trim().toLowerCase();
  if (!to) return { sent: false, reason: "No recipient address." };
  const from = notificationFromAddress();
  const token = process.env.POSTMARK_SERVER_TOKEN?.trim() ?? "";
  if (input.send) {
    await input.send({ from, to, subject: input.subject, text: input.text, html: input.html });
    return { sent: true, reason: null };
  }
  if (!token || !from) return { sent: false, reason: "Notification email is not configured." };
  const client = new ServerClient(token);
  const message = new Message(from, input.subject, input.html, input.text, to);
  await client.sendEmail(message);
  return { sent: true, reason: null };
}

export async function sendNeutralMessageNotice(input: {
  to: string;
  deepLink?: string;
  send?: (message: { from: string; to: string; subject: string; text: string; html?: string }) => Promise<void>;
}): Promise<{ sent: boolean; reason: string | null }> {
  const notice = neutralMessageNotice(input.deepLink ?? sageChatEmailLink(null));
  return sendNotificationEmail({
    to: input.to,
    subject: notice.subject,
    text: notice.text,
    html: notice.html,
    send: input.send
      ? async (message) => {
          await input.send?.({
            from: message.from,
            to: message.to,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
        }
      : undefined,
  });
}
