import assert from "node:assert/strict";
import { FakeDb } from "@/lib/messages/fake-admin";
import {
  prepareOutgoingProposals,
  RECIPIENT_CLARIFICATION,
  resolveSendingChannel,
} from "@/lib/messages/reply-recipient";
import { isSendableMessageProposal } from "@/lib/messages/proposal-send";

type Admin = Parameters<typeof prepareOutgoingProposals>[0];

const CASE = "case-1";
const ASHLEY = "user-ashley";
const KEVIN = "user-kevin";

function household(): FakeDb {
  const db = new FakeDb();
  db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
  db.seed("case_members", [
    { id: "m-ashley", case_id: CASE, user_id: ASHLEY, role: "parent", is_primary: true, display_name: "Ashley" },
    { id: "m-kevin", case_id: CASE, user_id: KEVIN, role: "parent", is_primary: false, display_name: "Kevin" },
  ]);
  db.seed("case_member_emails", [
    { case_id: CASE, case_member_id: "m-ashley", email: "ashley.reply@example.com" },
    { case_id: CASE, case_member_id: "m-kevin", email: "kevin.reply@example.com" },
  ]);
  db.seed("users", [
    { id: ASHLEY, email: "ashley@example.com", full_name: "Ashley Example" },
    { id: KEVIN, email: "kevin@example.com", full_name: "Kevin Example" },
  ]);
  return db;
}

function admin(db: FakeDb): Admin {
  return db as unknown as Admin;
}

async function main() {
  {
    const db = household();
    const channel = await resolveSendingChannel(admin(db), { userId: ASHLEY, caseId: CASE });
    assert.deepEqual(channel, { channel: "MyVow email", address: "case-1@ingest.example.com" });
  }

  {
    const db = household();
    db.seed("communication_notification_preferences", [
      { user_id: ASHLEY, case_id: CASE, preferred_outbound_channel: "connected_gmail" },
    ]);
    db.seed("gmail_connections", [
      {
        id: "g1",
        user_id: ASHLEY,
        case_id: CASE,
        gmail_address: "ashley.gmail@example.com",
        encrypted_refresh_token: "enc",
        scopes: ["https://www.googleapis.com/auth/gmail.send"],
        history_id: null,
        status: "disconnected",
        last_sync_at: null,
        last_error: null,
      },
    ]);
    const channel = await resolveSendingChannel(admin(db), { userId: ASHLEY, caseId: CASE });
    assert.equal("error" in channel, true);
    if ("error" in channel) assert.match(channel.error, /disconnected/i);
  }

  {
    const db = household();
    const prepared = await prepareOutgoingProposals(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      proposals: [{ type: "reply_coparent", draft: "I will confirm a plan.", recipient_email: null }],
    });
    assert.equal(prepared[0]?.recipient_email, "kevin.reply@example.com");
    assert.equal(prepared[0]?.recipient_name, "Kevin");
    assert.equal(prepared[0]?.sending_channel, "MyVow email");
    assert.equal(prepared[0]?.sending_address, "case-1@ingest.example.com");
    assert.equal(prepared[0]?.recipient_unresolved, false);
    assert.equal(isSendableMessageProposal(prepared[0]), true);
    assert.equal(db.table("messages").length, 0, "preparing a card never transmits");
  }

  {
    const db = household();
    db.seed("case_members", [
      { id: "m-other", case_id: CASE, user_id: "user-other", role: "parent", display_name: "Other" },
    ]);
    db.seed("users", [{ id: "user-other", email: "other@example.com", full_name: "Other Parent" }]);
    const prepared = await prepareOutgoingProposals(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      proposals: [{ type: "reply_coparent", draft: "Who gets this?", recipient_email: "" }],
    });
    assert.equal(prepared[0]?.recipient_unresolved, true);
    assert.match(prepared[0]?.recipient_clarification ?? "", /does not name which parent|Who should receive/i);
    assert.equal(isSendableMessageProposal(prepared[0]), false);
    assert.equal((prepared[0] as { approved?: boolean }).approved, undefined);
    assert.equal(db.table("messages").length, 0);
  }

  {
    const db = household();
    db.seed("conversations", [{ id: "conv-1", case_id: CASE, coparent_email: "kevin.reply@example.com" }]);
    const prepared = await prepareOutgoingProposals(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      conversationId: "conv-1",
      proposals: [
        {
          type: "reply_coparent",
          draft: "Approved earlier.",
          approved: true,
          recipient_email: null,
        },
      ],
    });
    assert.equal(prepared[0]?.approved, true);
    assert.equal(prepared[0]?.recipient_email, "kevin.reply@example.com");
    assert.equal(isSendableMessageProposal(prepared[0]), true);
    assert.equal(db.table("messages").length, 0, "an approved unsent card is not transmitted during prepare");
  }

  {
    const db = new FakeDb();
    db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
    db.seed("case_members", [
      { id: "m-ashley", case_id: CASE, user_id: ASHLEY, role: "parent", display_name: "Ashley" },
    ]);
    const prepared = await prepareOutgoingProposals(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      proposals: [{ type: "reply_coparent", draft: "Hello", recipient_email: "" }],
    });
    assert.equal(prepared[0]?.recipient_unresolved, true);
    assert.equal(
      (prepared[0]?.recipient_clarification ?? "").includes(RECIPIENT_CLARIFICATION) ||
        /no other parent/i.test(prepared[0]?.recipient_clarification ?? ""),
      true
    );
    assert.equal(isSendableMessageProposal(prepared[0]), false);
  }

  console.log("reply-recipient tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
