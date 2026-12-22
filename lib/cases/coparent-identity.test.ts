import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TEST_RECORD_EXCLUSION_REASON,
  activeCoparentMember,
  actorMayReplaceCoparent,
  authorNamesForMember,
  canCorrectTestExclusion,
  currentCoparentDisplayName,
  displayNameFromParts,
  familyMembershipGrantsAccess,
  hiddenFromOfficialMessages,
  isActiveParentMembership,
  isCivilCommunicatorNoticeExclusion,
  isReservedCommunicationAddress,
  manualExclusionRequiresAuditEvent,
  normalizeCoparentIdentity,
  presentCoparentIdentity,
  replaceConfirmationText,
  replacementRequestIsCurrent,
} from "@/lib/cases/coparent-identity";
import { recipientLabel } from "@/lib/reports/communication-record";
import { inviteSlotAction, presentCoparent } from "@/lib/cases/coparent-invitation";
import { knownCoparentsFromRows } from "@/lib/sage/known-coparents";
import { civilCommunicatorAuthorIds } from "@/lib/civil-communicator/reconcile";
import { civilCommunicatorOutboundDecision } from "@/lib/civil-communicator/outbound";
import { CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";
import { senderIdentity } from "@/lib/record/record-present";
import { exclusionReason, separateExcluded } from "@/lib/record/record-present";

const external = normalizeCoparentIdentity({
  firstName: "Kevin",
  lastName: "Example",
  displayName: "Kevin",
  civilCommunicatorAuthorName: "Kevin",
  participationKind: "external",
});
assert.equal(external.ok, true);
if (external.ok) {
  assert.equal(external.identity.participationKind, "external");
  assert.equal(external.identity.externalEmail, null);
  assert.equal(external.identity.displayName, "Kevin");
}

assert.equal(
  normalizeCoparentIdentity({
    displayName: "Kevin",
    externalEmail: "response@cc-messaging.com",
  }).ok,
  false
);
assert.equal(isReservedCommunicationAddress("no-reply@cc-messaging.com"), true);
assert.equal(displayNameFromParts({ firstName: "Allison", lastName: "Spink" }), "Allison Spink");

const managed = presentCoparentIdentity({
  id: "member-external",
  user_id: null,
  display_name: "Kevin",
  first_name: "Kevin",
  last_name: "Example",
  participation_kind: "external",
  membership_status: "active",
  civil_communicator_author_name: "K. Example",
});
assert.equal(managed?.participationKind, "external");
assert.equal(managed?.userId, null);

assert.equal(
  isActiveParentMembership({
    role: "parent",
    membership_status: "replaced",
    user_id: null,
  }),
  false
);
assert.equal(
  activeCoparentMember(
    [
      { id: "owner", user_id: "owner-1", role: "parent", membership_status: "active" },
      { id: "old", user_id: null, role: "parent", membership_status: "replaced", display_name: "CoParent Test" },
      { id: "new", user_id: null, role: "parent", membership_status: "active", display_name: "Kevin" },
    ],
    "owner-1"
  )?.id,
  "new"
);

assert.equal(
  inviteSlotAction(
    [
      { id: "owner", userId: "owner-1", role: "parent" },
      { id: "old", userId: null, role: "parent", membershipStatus: "replaced" },
      { id: "new", userId: null, role: "parent", membershipStatus: "active" },
    ],
    "owner-1"
  ).action,
  "update"
);

const presented = presentCoparent({
  currentUserId: "owner-1",
  members: [
    {
      id: "owner",
      userId: "owner-1",
      displayName: "Allison",
      externalEmail: null,
      status: "connected",
      sentAt: null,
      lastError: null,
    },
    {
      id: "old",
      userId: null,
      displayName: "CoParent Test",
      externalEmail: "test@example.com",
      status: "connected",
      sentAt: null,
      lastError: null,
      membershipStatus: "replaced",
    },
    {
      id: "new",
      userId: null,
      displayName: "Kevin",
      externalEmail: null,
      status: "not_invited",
      sentAt: null,
      lastError: null,
      membershipStatus: "active",
      participationKind: "external",
    },
  ],
  users: [],
  addresses: [],
});
assert.equal(presented.name, "Kevin");
assert.equal(presented.status, "external");
assert.equal(presented.email, null);

const staleReplacedLogin = presentCoparent({
  currentUserId: "owner-1",
  activeMemberId: "new",
  members: [
    {
      id: "owner",
      userId: "owner-1",
      displayName: "Allison",
      externalEmail: null,
      status: "connected",
      sentAt: null,
      lastError: null,
      membershipStatus: "active",
    },
    {
      id: "old",
      userId: "test-user",
      displayName: "CoParent Test",
      externalEmail: "test@example.com",
      status: "connected",
      sentAt: null,
      lastError: null,
      membershipStatus: "replaced",
    },
    {
      id: "new",
      userId: null,
      displayName: "Kevin",
      externalEmail: null,
      status: "not_invited",
      sentAt: null,
      lastError: null,
      membershipStatus: "active",
      participationKind: "external",
    },
  ],
  users: [{ id: "test-user", fullName: "CoParent Test", email: "test@example.com" }],
  addresses: [{ caseMemberId: "old", email: "test@example.com", isReply: true }],
});
assert.equal(staleReplacedLogin.name, "Kevin");
assert.equal(staleReplacedLogin.status, "external");
assert.equal(staleReplacedLogin.email, null);

assert.deepEqual(
  knownCoparentsFromRows(
    [
      { id: "owner", user_id: "owner-1", display_name: "Allison", membership_status: "active" },
      { id: "old", user_id: null, display_name: "CoParent Test", membership_status: "replaced" },
      { id: "new", user_id: null, display_name: "Kevin", membership_status: "active" },
    ],
    [],
    [{ case_member_id: "old", email: "test@example.com", is_reply: true }],
    "owner-1"
  ),
  [{ name: "Kevin", email: null }]
);

assert.deepEqual(
  civilCommunicatorAuthorIds("K. Example", [
    {
      id: "new",
      user_id: null,
      display_name: "Kevin",
      civil_communicator_author_name: "K. Example",
      membership_status: "active",
    },
    {
      id: "old",
      user_id: null,
      display_name: "CoParent Test",
      membership_status: "replaced",
    },
  ]),
  ["member:new"]
);
assert.equal(authorNamesForMember({ civil_communicator_author_name: "K. Example", display_name: "Kevin" }).includes("k. example"), true);

const historical = senderIdentity(
  {
    id: "msg-1",
    created_at: "2026-12-01T00:00:00Z",
    direction: "incoming",
    sender_id: "test-user",
    sender_external_email: "test@example.com",
    original_content: "Test message",
    conversation_id: "conv-1",
    current_status: "delivered",
    delivery_status: "delivered",
    delivered_at: "2026-12-01T00:00:00Z",
    has_attachments: false,
    record_exclusion_reason: null,
  },
  new Map([["test-user", { id: "test-user", full_name: "CoParent Test", email: "test@example.com", timezone: null }]]),
  [
    {
      id: "old",
      user_id: null,
      historical_user_id: "test-user",
      display_name: "CoParent Test",
      external_email: "test@example.com",
      invited_email: null,
      invited_name: "CoParent Test",
      membership_status: "replaced",
    },
  ]
);
assert.equal(historical.name, "CoParent Test");
assert.notEqual(historical.name, "Kevin");

const historicalWithReplacement = senderIdentity(
  {
    id: "msg-1",
    created_at: "2026-12-01T00:00:00Z",
    direction: "incoming",
    sender_id: "test-user",
    sender_external_email: "test@example.com",
    original_content: "Test message",
    conversation_id: "conv-1",
    current_status: "delivered",
    delivery_status: "delivered",
    delivered_at: "2026-12-01T00:00:00Z",
    has_attachments: false,
    record_exclusion_reason: null,
  },
  new Map([
    ["test-user", { id: "test-user", full_name: "CoParent Test", email: "test@example.com", timezone: null }],
  ]),
  [
    {
      id: "old",
      user_id: null,
      historical_user_id: "test-user",
      display_name: "CoParent Test",
      external_email: "test@example.com",
      invited_email: null,
      invited_name: "CoParent Test",
      membership_status: "replaced",
    },
    {
      id: "new",
      user_id: null,
      historical_user_id: null,
      display_name: "Kevin",
      external_email: "kevin@example.com",
      invited_email: null,
      invited_name: "Kevin",
      membership_status: "active",
    },
  ]
);
assert.equal(historicalWithReplacement.name, "CoParent Test");
assert.equal(recipientLabel({ recipientEmail: "test@example.com" }), "test@example.com");
assert.notEqual(recipientLabel({ recipientEmail: "test@example.com" }), "Kevin");
assert.equal(
  currentCoparentDisplayName(
    [
      { user_id: "owner-1", display_name: "Allison", membership_status: "active" },
      { user_id: null, display_name: "CoParent Test", membership_status: "replaced" },
      { user_id: null, display_name: "Kevin", membership_status: "active" },
    ],
    "owner-1"
  ),
  "Kevin"
);
assert.equal(familyMembershipGrantsAccess({ user_id: null, membership_status: "replaced" }), false);
assert.equal(familyMembershipGrantsAccess({ user_id: "test-user", membership_status: "active" }), true);
assert.equal(hiddenFromOfficialMessages(TEST_RECORD_EXCLUSION_REASON), false);
assert.equal(hiddenFromOfficialMessages("Accepted. This notice is preserved as evidence and is not a co-parent communication."), true);
assert.equal(canCorrectTestExclusion(TEST_RECORD_EXCLUSION_REASON), true);
assert.equal(canCorrectTestExclusion("Accepted. This notice is preserved as evidence and is not a co-parent communication."), false);

assert.equal(exclusionReason(TEST_RECORD_EXCLUSION_REASON), TEST_RECORD_EXCLUSION_REASON);
assert.deepEqual(
  separateExcluded([
    {
      number: "MSG-001",
      message: {
        id: "msg-1",
        created_at: "2026-12-01T00:00:00Z",
        direction: "incoming",
        sender_id: "test-user",
        sender_external_email: "test@example.com",
        original_content: "Test message",
        conversation_id: "conv-1",
        current_status: "delivered",
        delivery_status: "delivered",
        delivered_at: "2026-12-01T00:00:00Z",
        has_attachments: false,
        record_exclusion_reason: TEST_RECORD_EXCLUSION_REASON,
      },
    },
  ]).kept,
  []
);
assert.equal(
  separateExcluded([
    {
      number: "MSG-001",
      message: {
        id: "msg-1",
        created_at: "2026-12-01T00:00:00Z",
        direction: "incoming",
        sender_id: "test-user",
        sender_external_email: "test@example.com",
        original_content: "Test message",
        conversation_id: "conv-1",
        current_status: "delivered",
        delivery_status: "delivered",
        delivered_at: "2026-12-01T00:00:00Z",
        has_attachments: false,
        record_exclusion_reason: null,
      },
    },
  ]).kept.length,
  1
);

assert.match(replaceConfirmationText("CoParent Test"), /lose access/);
assert.match(replaceConfirmationText("CoParent Test"), /does not send an invitation/);

const ccSend = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "Please confirm pickup.",
  hasAttachments: false,
  isReply: true,
  capturedReplyMessageId: "<notice@cc>",
  subject: "Re: Pickup",
  observedSubcategories: [],
});
assert.equal(ccSend.action, "send");
if (ccSend.action === "send") {
  assert.equal(ccSend.routingEmail, CIVIL_COMMUNICATOR_REPLY_EMAIL);
  assert.notEqual(ccSend.routingEmail, "kevin@example.com");
}

const deployedUpdate = readFileSync(
  resolve("supabase/migrations/20261220190000_evidence_phase1_clarifications.sql"),
  "utf8"
);
const revisedMigration = readFileSync(
  resolve("supabase/migrations/20261222140000_coparent_identity.sql"),
  "utf8"
);
const evidenceChecks = [
  "Message identity cannot be modified.",
  "Message case association cannot be modified.",
  "Message direction cannot be modified.",
  "Message sender cannot be modified.",
  "Message sender address cannot be modified.",
  "Original message content cannot be modified.",
  "Original message hash cannot be modified.",
  "Message timestamp cannot be modified.",
  "Message conversation association cannot be modified.",
  "Message recipient cannot be modified.",
  "Message recipient copy list cannot be modified.",
  "External communication identifier cannot be modified.",
  "Recorded attachment provenance cannot be removed.",
  "Message approval timestamp cannot be modified.",
  "Send attempt identifier cannot be modified.",
];
for (const check of evidenceChecks) {
  assert.equal(deployedUpdate.includes(check), true, check);
  assert.equal(revisedMigration.includes(check), true, check);
}
assert.match(revisedMigration, /role = 'parent'/);
assert.match(revisedMigration, /child_id IS NULL/);
assert.match(revisedMigration, /column_name = 'child_id'/);
assert.match(revisedMigration, /replace_case_coparent/);
assert.match(revisedMigration, /record_exclusion_events/);
assert.match(revisedMigration, /Record exclusion events cannot be changed or deleted/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.set_record_report_exclusion[\s\S]*FROM PUBLIC/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.set_record_report_exclusion[\s\S]*FROM anon/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.set_record_report_exclusion[\s\S]*FROM authenticated/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.replace_case_coparent[\s\S]*FROM PUBLIC/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.replace_case_coparent[\s\S]*FROM anon/);
assert.match(revisedMigration, /REVOKE ALL ON FUNCTION public\.replace_case_coparent[\s\S]*FROM authenticated/);
assert.match(revisedMigration, /GRANT EXECUTE ON FUNCTION public\.set_record_report_exclusion[\s\S]*TO service_role/);
assert.match(revisedMigration, /GRANT EXECUTE ON FUNCTION public\.replace_case_coparent[\s\S]*TO service_role/);
assert.doesNotMatch(revisedMigration, /GRANT EXECUTE ON FUNCTION public\.(set_record_report_exclusion|replace_case_coparent)[\s\S]*TO (anon|authenticated|PUBLIC)/);
assert.match(revisedMigration, /is_primary IS TRUE/);
assert.match(revisedMigration, /FOR UPDATE/);
assert.match(revisedMigration, /p_expected_member_id/);
assert.match(revisedMigration, /The current co-parent changed/);
assert.match(revisedMigration, /This notice is preserved as evidence and is not a co-parent communication/);
assert.match(revisedMigration, /created_at >= transaction_timestamp\(\)/);

assert.equal(
  actorMayReplaceCoparent(
    { user_id: "owner-1", role: "parent", is_primary: true, membership_status: "active" },
    "owner-1"
  ),
  true
);
assert.equal(
  actorMayReplaceCoparent(
    { user_id: "coparent-1", role: "parent", is_primary: false, membership_status: "active" },
    "coparent-1"
  ),
  false
);
assert.equal(replacementRequestIsCurrent("member-old", "member-old"), true);
assert.equal(replacementRequestIsCurrent("member-old", "member-new"), false);
assert.equal(replacementRequestIsCurrent("", "member-old"), false);

const noticeReason =
  "Accepted communication. This notice is preserved as evidence and is not a co-parent communication.";
assert.equal(isCivilCommunicatorNoticeExclusion(noticeReason), true);
assert.equal(
  manualExclusionRequiresAuditEvent({ previousReason: null, nextReason: noticeReason }),
  false
);
assert.equal(
  manualExclusionRequiresAuditEvent({
    previousReason: null,
    nextReason: TEST_RECORD_EXCLUSION_REASON,
  }),
  true
);
assert.equal(
  manualExclusionRequiresAuditEvent({
    previousReason: TEST_RECORD_EXCLUSION_REASON,
    nextReason: null,
  }),
  true
);

const replaceRoute = readFileSync(resolve("app/api/cases/coparent/replace/route.ts"), "utf8");
assert.match(replaceRoute, /viewerId: auth\.userId/);
assert.doesNotMatch(replaceRoute, /body\.(actorId|actor_id|userId|user_id)/);
const restoreRoute = readFileSync(resolve("app/api/cases/coparent/records/route.ts"), "utf8");
assert.match(restoreRoute, /actorId: auth\.userId/);
assert.doesNotMatch(restoreRoute, /body\.(actorId|actor_id|userId|user_id)/);

console.log("coparent identity tests passed");
