import assert from "node:assert/strict";
import {
  notificationFromAddress,
  neutralMessageNotice,
  sageChatEmailLink,
  sendNeutralMessageNotice,
} from "@/lib/notifications/neutral-email";

assert.equal(
  notificationFromAddress("notices@myvow.example"),
  "MyVow Parenting <notices@myvow.example>"
);
assert.equal(
  notificationFromAddress("Old Name <notices@myvow.example>"),
  "MyVow Parenting <notices@myvow.example>"
);

assert.match(sageChatEmailLink("session-1"), /\/sage\/session-1$/);
assert.match(sageChatEmailLink(null, "conv-1"), /\/sage\/open\?conversation_id=conv-1$/);

const notice = neutralMessageNotice(sageChatEmailLink("session-1"));
assert.equal(notice.subject, "New message in MyVow Parenting");
assert.match(notice.text, /Open Sage/);
assert.match(notice.html, /Open Sage/);
assert.match(notice.html, /#5B7A52/);
assert.match(notice.html, /Horiztonal%20logo%20translucent\.png/);
assert.match(notice.html, /\/sage\/session-1/);
assert.doesNotMatch(notice.text, /Please bring the forms/);
assert.doesNotMatch(notice.html, /Please bring the forms/);
assert.doesNotMatch(notice.text, /Ashley/);
assert.doesNotMatch(notice.html, /co-parent/i);
assert.doesNotMatch(notice.html, /\/messages/);

async function main() {
  process.env.POSTMARK_FROM_EMAIL = "notices@myvow.example";
  let captured: { from: string; text: string; html?: string } | null = null;
  const sent = await sendNeutralMessageNotice({
    to: "parent@example.com",
    deepLink: sageChatEmailLink("session-1"),
    send: async (message) => {
      captured = message;
    },
  });
  assert.equal(sent.sent, true);
  const delivered = captured as { from: string; text: string; html?: string } | null;
  assert.equal(delivered?.from, "MyVow Parenting <notices@myvow.example>");
  assert.match(delivered?.text ?? "", /\/sage\/session-1/);
  assert.match(delivered?.html ?? "", /Open Sage/);
  console.log("neutral email tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
