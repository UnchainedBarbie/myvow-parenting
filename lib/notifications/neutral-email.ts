import { ServerClient, Message } from "postmark";

export function appOrigin(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.GMAIL_OAUTH_REDIRECT_URI?.replace(/\/api\/gmail\/oauth\/callback$/, "") ||
    "https://myvow-parenting.vercel.app"
  );
}

export function neutralMessageNotice(deepLink = `${appOrigin()}/messages`): { subject: string; text: string } {
  return {
    subject: "New message in MyVow Parenting",
    text: [
      "You have a new co-parent message in MyVow Parenting.",
      `Open MyVow Parenting to read it: ${deepLink}`,
      "This notice does not include the message text.",
    ].join("\n"),
  };
}

export async function sendNeutralMessageNotice(input: {
  to: string;
  send?: (message: { from: string; to: string; subject: string; text: string }) => Promise<void>;
}): Promise<{ sent: boolean; reason: string | null }> {
  const to = input.to.trim().toLowerCase();
  if (!to) return { sent: false, reason: "No recipient address." };
  const from = process.env.POSTMARK_FROM_EMAIL?.trim() ?? "";
  const token = process.env.POSTMARK_SERVER_TOKEN?.trim() ?? "";
  const notice = neutralMessageNotice();
  if (input.send) {
    await input.send({ from, to, subject: notice.subject, text: notice.text });
    return { sent: true, reason: null };
  }
  if (!token || !from) return { sent: false, reason: "Notification email is not configured." };
  const client = new ServerClient(token);
  const message = new Message(from, notice.subject, undefined, notice.text, to);
  await client.sendEmail(message);
  return { sent: true, reason: null };
}
