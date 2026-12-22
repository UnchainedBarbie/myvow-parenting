import type { getServiceRoleClient } from "@/lib/supabase/server";
import { normalizeMemberEmail, registerCaseMemberEmail } from "@/lib/cases/register-member-email";
import { CIVIL_COMMUNICATOR_SERVICE_ADDRESSES } from "@/lib/civil-communicator/parse";
import { CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";

type Admin = ReturnType<typeof getServiceRoleClient>;

export const TEST_RECORD_EXCLUSION_REASON =
  "Excluded as a confirmed test record. The original evidence remains stored.";

export type ParticipationKind = "external" | "registered";

export type CoparentIdentityInput = {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  externalEmail?: string | null;
  civilCommunicatorAuthorName?: string | null;
  participationKind?: string | null;
};

export type CoparentIdentity = {
  id: string | null;
  firstName: string;
  lastName: string;
  displayName: string;
  externalEmail: string | null;
  civilCommunicatorAuthorName: string | null;
  participationKind: ParticipationKind;
  membershipStatus: "active" | "replaced";
  userId: string | null;
  historicalUserId: string | null;
};

export type MemberIdentityRow = {
  id?: string | null;
  user_id?: string | null;
  role?: string | null;
  child_id?: string | null;
  display_name?: string | null;
  invited_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  external_email?: string | null;
  invited_email?: string | null;
  civil_communicator_author_name?: string | null;
  participation_kind?: string | null;
  membership_status?: string | null;
  historical_user_id?: string | null;
  is_participating?: boolean | null;
  is_primary?: boolean | null;
  invitation_status?: string | null;
  invitation_sent_at?: string | null;
  invitation_last_error?: string | null;
};

export function cleanName(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function displayNameFromParts(input: {
  displayName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  const display = cleanName(input.displayName);
  if (display) return display;
  return [cleanName(input.firstName), cleanName(input.lastName)].filter(Boolean).join(" ");
}

export function participationKindOf(value: string | null | undefined, userId?: string | null): ParticipationKind {
  if (value === "external" || value === "registered") return value;
  return (userId ?? "").trim() ? "registered" : "external";
}

export function isReplacedMembership(row: { membership_status?: string | null }): boolean {
  return (row.membership_status ?? "").trim().toLowerCase() === "replaced";
}

export function familyMembershipGrantsAccess(row: {
  user_id?: string | null;
  membership_status?: string | null;
} | null | undefined): boolean {
  if (!row) return false;
  if (!(row.user_id ?? "").trim()) return false;
  return !isReplacedMembership(row);
}

export function isTestRecordExclusion(reason: string | null | undefined): boolean {
  return (reason ?? "").trim() === TEST_RECORD_EXCLUSION_REASON;
}

/** Civil Communicator notices stay hidden from Messages. Test-record exclusions stay visible. */
export function hiddenFromOfficialMessages(reason: string | null | undefined): boolean {
  const text = (reason ?? "").trim();
  if (!text) return false;
  return !isTestRecordExclusion(text);
}

export function canCorrectTestExclusion(reason: string | null | undefined): boolean {
  return isTestRecordExclusion(reason);
}

export const CIVIL_COMMUNICATOR_NOTICE_EXCLUSION_SUFFIX =
  "This notice is preserved as evidence and is not a co-parent communication.";

export function isCivilCommunicatorNoticeExclusion(reason: string | null | undefined): boolean {
  return (reason ?? "").trim().endsWith(CIVIL_COMMUNICATOR_NOTICE_EXCLUSION_SUFFIX);
}

export function actorMayReplaceCoparent(row: {
  user_id?: string | null;
  role?: string | null;
  is_primary?: boolean | null;
  membership_status?: string | null;
} | null | undefined, actorId: string): boolean {
  if (!row) return false;
  if ((row.user_id ?? "").trim() !== actorId.trim()) return false;
  if ((row.role ?? "parent") !== "parent") return false;
  if (row.is_primary !== true) return false;
  return !isReplacedMembership(row);
}

export function replacementRequestIsCurrent(
  expectedMemberId: string | null | undefined,
  currentMemberId: string | null | undefined
): boolean {
  const expected = (expectedMemberId ?? "").trim();
  const current = (currentMemberId ?? "").trim();
  return Boolean(expected) && expected === current;
}

export function manualExclusionRequiresAuditEvent(input: {
  previousReason?: string | null;
  nextReason?: string | null;
}): boolean {
  const previous = (input.previousReason ?? "").trim();
  const next = (input.nextReason ?? "").trim();
  if (previous === next) return false;
  if (!previous && isCivilCommunicatorNoticeExclusion(next)) return false;
  return true;
}

export function currentCoparentDisplayName(
  members: Array<{
    user_id?: string | null;
    display_name?: string | null;
    external_email?: string | null;
    membership_status?: string | null;
  }>,
  viewerId: string
): string | null {
  const others = members.filter(
    (row) => (row.user_id ?? "").trim() !== viewerId && !isReplacedMembership(row)
  );
  const connected = others.find((row) => (row.user_id ?? "").trim());
  if (connected) return (connected.display_name ?? "").trim() || null;
  const unlinked = others.find((row) => !(row.user_id ?? "").trim());
  return (unlinked?.display_name ?? unlinked?.external_email ?? "").trim() || null;
}

export function isActiveParentMembership(row: MemberIdentityRow): boolean {
  if ((row.role ?? "parent") !== "parent") return false;
  if ((row.child_id ?? "").trim()) return false;
  if (isReplacedMembership(row)) return false;
  return true;
}

export function reservedCommunicationAddresses(): string[] {
  return [
    ...CIVIL_COMMUNICATOR_SERVICE_ADDRESSES,
    CIVIL_COMMUNICATOR_REPLY_EMAIL.toLowerCase(),
  ];
}

export function isReservedCommunicationAddress(email: string | null | undefined): boolean {
  const value = (email ?? "").trim().toLowerCase();
  return Boolean(value) && reservedCommunicationAddresses().includes(value);
}

export function normalizeCoparentIdentity(input: CoparentIdentityInput):
  | { ok: true; identity: Omit<CoparentIdentity, "id" | "membershipStatus" | "userId" | "historicalUserId"> }
  | { ok: false; error: string } {
  const firstName = cleanName(input.firstName);
  const lastName = cleanName(input.lastName);
  const displayName = displayNameFromParts({
    displayName: input.displayName,
    firstName,
    lastName,
  });
  if (!displayName) return { ok: false, error: "Enter a first name, last name, or display name." };
  const emailRaw = (input.externalEmail ?? "").trim();
  const externalEmail = emailRaw ? normalizeMemberEmail(emailRaw) : null;
  if (emailRaw && !externalEmail) return { ok: false, error: "Enter a valid external communication email." };
  if (externalEmail && isReservedCommunicationAddress(externalEmail)) {
    return {
      ok: false,
      error: "Use the co-parent's personal email. Civil Communicator service and routing addresses stay separate.",
    };
  }
  const participationKind = participationKindOf(input.participationKind);
  return {
    ok: true,
    identity: {
      firstName,
      lastName,
      displayName,
      externalEmail,
      civilCommunicatorAuthorName: cleanName(input.civilCommunicatorAuthorName) || null,
      participationKind,
    },
  };
}

export function presentCoparentIdentity(row: MemberIdentityRow | null | undefined): CoparentIdentity | null {
  if (!row?.id) return null;
  const displayName =
    displayNameFromParts({
      displayName: row.display_name,
      firstName: row.first_name,
      lastName: row.last_name,
    }) || cleanName(row.invited_name);
  return {
    id: row.id,
    firstName: cleanName(row.first_name),
    lastName: cleanName(row.last_name),
    displayName,
    externalEmail: normalizeMemberEmail(row.external_email) || normalizeMemberEmail(row.invited_email),
    civilCommunicatorAuthorName: cleanName(row.civil_communicator_author_name) || null,
    participationKind: participationKindOf(row.participation_kind, row.user_id),
    membershipStatus: isReplacedMembership(row) ? "replaced" : "active",
    userId: (row.user_id ?? "").trim() || null,
    historicalUserId: (row.historical_user_id ?? "").trim() || null,
  };
}

export function authorNamesForMember(row: MemberIdentityRow): string[] {
  return [
    row.civil_communicator_author_name,
    row.display_name,
    row.invited_name,
    displayNameFromParts({ firstName: row.first_name, lastName: row.last_name }),
    row.first_name,
  ]
    .map((value) => cleanName(value).toLowerCase())
    .filter(Boolean);
}

export function replaceConfirmationText(currentName: string): string {
  const name = cleanName(currentName) || "the current co-parent";
  return [
    `Replace ${name} with the actual co-parent.`,
    "The current account will lose access to this family.",
    "Historical communications stay attributed to the original sender.",
    "Only records you mark as test records are excluded from official reports.",
    "Children, calendars, schedules, documents, expenses, Gmail, and Civil Communicator settings stay in place.",
    "This does not send an invitation.",
  ].join(" ");
}

const MEMBER_SELECT =
  "id, user_id, role, child_id, display_name, invited_name, first_name, last_name, external_email, invited_email, civil_communicator_author_name, participation_kind, membership_status, historical_user_id, is_participating, is_primary, invitation_status, invitation_sent_at, invitation_last_error";

export async function loadCaseParentMembers(admin: Admin, caseId: string): Promise<MemberIdentityRow[]> {
  const detailed = await admin.from("case_members").select(MEMBER_SELECT).eq("case_id", caseId).eq("role", "parent");
  if (!detailed.error) return (detailed.data ?? []) as MemberIdentityRow[];
  const withoutChild = await admin
    .from("case_members")
    .select(
      "id, user_id, role, display_name, invited_name, first_name, last_name, external_email, invited_email, civil_communicator_author_name, participation_kind, membership_status, historical_user_id, is_participating, is_primary, invitation_status, invitation_sent_at, invitation_last_error"
    )
    .eq("case_id", caseId)
    .eq("role", "parent");
  if (!withoutChild.error) return (withoutChild.data ?? []) as MemberIdentityRow[];
  const fallback = await admin
    .from("case_members")
    .select("id, user_id, role, display_name, invited_name, external_email, invited_email, invitation_status, is_primary")
    .eq("case_id", caseId)
    .eq("role", "parent");
  return (fallback.data ?? []) as MemberIdentityRow[];
}

export function activeCoparentMember(members: MemberIdentityRow[], viewerId: string): MemberIdentityRow | null {
  return (
    members.find(
      (row) => isActiveParentMembership(row) && (row.user_id ?? "").trim() !== viewerId
    ) ?? null
  );
}

/** One current co-parent membership for Family, Profile, Communication Channels, and Sage. */
export async function loadActiveCoparentIdentity(
  admin: Admin,
  caseId: string,
  viewerId: string
): Promise<{
  members: MemberIdentityRow[];
  member: MemberIdentityRow | null;
  identity: CoparentIdentity | null;
}> {
  const members = await loadCaseParentMembers(admin, caseId);
  const member = activeCoparentMember(members, viewerId);
  return { members, member, identity: presentCoparentIdentity(member) };
}

async function saveMemberEmail(
  admin: Admin,
  input: { caseId: string; memberId: string; email: string | null }
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.email) return { ok: true };
  const saved = await registerCaseMemberEmail(admin, {
    caseId: input.caseId,
    caseMemberId: input.memberId,
    email: input.email,
  });
  if (!saved.ok) return { ok: false, error: saved.message };
  return { ok: true };
}

export async function manageCoparentIdentity(
  admin: Admin,
  input: {
    caseId: string;
    viewerId: string;
    identity: CoparentIdentityInput;
  }
): Promise<{ ok: true; coparent: CoparentIdentity } | { ok: false; status: number; error: string }> {
  const normalized = normalizeCoparentIdentity(input.identity);
  if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
  const members = await loadCaseParentMembers(admin, input.caseId);
  const current = activeCoparentMember(members, input.viewerId);
  const fields = {
    first_name: normalized.identity.firstName || null,
    last_name: normalized.identity.lastName || null,
    display_name: normalized.identity.displayName,
    invited_name: normalized.identity.displayName,
    external_email: normalized.identity.externalEmail,
    civil_communicator_author_name: normalized.identity.civilCommunicatorAuthorName,
    participation_kind: normalized.identity.participationKind,
  };

  if (!current?.id) {
    const inserted = await admin
      .from("case_members")
      .insert({
        case_id: input.caseId,
        user_id: null,
        role: "parent",
        is_primary: false,
        is_participating: false,
        invitation_status: "not_invited",
        membership_status: "active",
        ...fields,
      })
      .select(MEMBER_SELECT)
      .maybeSingle();
    if (inserted.error || !inserted.data) {
      return { ok: false, status: 500, error: inserted.error?.message ?? "The co-parent could not be saved." };
    }
    const created = inserted.data as MemberIdentityRow;
    const emailSaved = await saveMemberEmail(admin, {
      caseId: input.caseId,
      memberId: created.id ?? "",
      email: normalized.identity.externalEmail,
    });
    if (!emailSaved.ok) return { ok: false, status: 409, error: emailSaved.error };
    const presented = presentCoparentIdentity(created);
    if (!presented) return { ok: false, status: 500, error: "The co-parent could not be saved." };
    return { ok: true, coparent: presented };
  }

  const nextKind = normalized.identity.participationKind;
  const revokeAccess = Boolean(current.user_id) && nextKind === "external";
  const update = {
    ...fields,
    ...(revokeAccess
      ? {
          historical_user_id: current.user_id,
          user_id: null,
          is_participating: false,
          invitation_token_hash: null,
          invitation_expires_at: null,
        }
      : {}),
  };
  const updated = await admin.from("case_members").update(update).eq("id", current.id).eq("case_id", input.caseId);
  if (updated.error) return { ok: false, status: 500, error: updated.error.message };
  const emailSaved = await saveMemberEmail(admin, {
    caseId: input.caseId,
    memberId: current.id,
    email: normalized.identity.externalEmail,
  });
  if (!emailSaved.ok) return { ok: false, status: 409, error: emailSaved.error };
  const presented = presentCoparentIdentity({ ...current, ...update, id: current.id });
  if (!presented) return { ok: false, status: 500, error: "The co-parent could not be saved." };
  return { ok: true, coparent: presented };
}

function missingCoparentMigration(message: string | undefined): boolean {
  return /replace_case_coparent|set_record_report_exclusion|record_exclusion_events|membership_status/i.test(
    message ?? ""
  );
}

async function setRecordReportExclusion(
  admin: Admin,
  input: {
    caseId: string;
    actorId: string;
    recordKind: "message" | "document";
    recordId: string;
    action: "exclude" | "restore";
    reason: string;
  }
): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const result = await admin.rpc("set_record_report_exclusion", {
    p_case_id: input.caseId,
    p_actor_id: input.actorId,
    p_record_kind: input.recordKind,
    p_record_id: input.recordId,
    p_action: input.action,
    p_reason: input.reason,
  });
  if (result.error) {
    if (missingCoparentMigration(result.error.message)) {
      return { ok: false, error: "Apply the co-parent identity migration before changing report inclusion." };
    }
    return { ok: false, error: result.error.message };
  }
  return { ok: true, changed: result.data === true };
}

export async function excludeTestRecords(
  admin: Admin,
  input: { caseId: string; actorId: string; messageIds: string[]; documentIds: string[] }
): Promise<{ ok: true; messages: number; documents: number } | { ok: false; error: string }> {
  let messages = 0;
  let documents = 0;
  for (const id of [...new Set(input.messageIds.map((value) => value.trim()).filter(Boolean))]) {
    const updated = await setRecordReportExclusion(admin, {
      caseId: input.caseId,
      actorId: input.actorId,
      recordKind: "message",
      recordId: id,
      action: "exclude",
      reason: TEST_RECORD_EXCLUSION_REASON,
    });
    if (!updated.ok) return updated;
    if (updated.changed) messages += 1;
  }
  for (const id of [...new Set(input.documentIds.map((value) => value.trim()).filter(Boolean))]) {
    const updated = await setRecordReportExclusion(admin, {
      caseId: input.caseId,
      actorId: input.actorId,
      recordKind: "document",
      recordId: id,
      action: "exclude",
      reason: TEST_RECORD_EXCLUSION_REASON,
    });
    if (!updated.ok) return updated;
    if (updated.changed) documents += 1;
  }
  return { ok: true, messages, documents };
}

export async function restoreTestRecords(
  admin: Admin,
  input: {
    caseId: string;
    actorId: string;
    messageIds: string[];
    documentIds: string[];
    correctionReason: string;
  }
): Promise<{ ok: true; messages: number; documents: number } | { ok: false; status: number; error: string }> {
  const reason = cleanName(input.correctionReason);
  if (!reason) return { ok: false, status: 400, error: "Enter a correction reason." };
  let messages = 0;
  let documents = 0;
  for (const id of [...new Set(input.messageIds.map((value) => value.trim()).filter(Boolean))]) {
    const restored = await setRecordReportExclusion(admin, {
      caseId: input.caseId,
      actorId: input.actorId,
      recordKind: "message",
      recordId: id,
      action: "restore",
      reason,
    });
    if (!restored.ok) return { ok: false, status: 409, error: restored.error };
    if (restored.changed) messages += 1;
  }
  for (const id of [...new Set(input.documentIds.map((value) => value.trim()).filter(Boolean))]) {
    const restored = await setRecordReportExclusion(admin, {
      caseId: input.caseId,
      actorId: input.actorId,
      recordKind: "document",
      recordId: id,
      action: "restore",
      reason,
    });
    if (!restored.ok) return { ok: false, status: 409, error: restored.error };
    if (restored.changed) documents += 1;
  }
  return { ok: true, messages, documents };
}

export async function replaceCoparentIdentity(
  admin: Admin,
  input: {
    caseId: string;
    viewerId: string;
    identity: CoparentIdentityInput;
    confirm: boolean;
    expectedCurrentMemberId?: string | null;
    testMessageIds?: string[];
    testDocumentIds?: string[];
  }
): Promise<
  | { ok: true; previous: CoparentIdentity; coparent: CoparentIdentity; excludedMessages: number; excludedDocuments: number }
  | { ok: false; status: number; error: string }
> {
  if (!input.confirm) {
    return { ok: false, status: 400, error: "Confirm the replacement before changing the co-parent." };
  }
  const normalized = normalizeCoparentIdentity(input.identity);
  if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
  const members = await loadCaseParentMembers(admin, input.caseId);
  const actor = members.find((row) => (row.user_id ?? "").trim() === input.viewerId) ?? null;
  if (!actorMayReplaceCoparent(actor, input.viewerId)) {
    return { ok: false, status: 403, error: "Only the family account owner can replace the co-parent." };
  }
  const current = activeCoparentMember(members, input.viewerId);
  if (!current?.id) return { ok: false, status: 409, error: "There is no active co-parent to replace." };
  if (!replacementRequestIsCurrent(input.expectedCurrentMemberId, current.id)) {
    return {
      ok: false,
      status: 409,
      error: "The current co-parent changed. Reload and confirm the replacement again.",
    };
  }
  const previous = presentCoparentIdentity(current);
  if (!previous) return { ok: false, status: 500, error: "The current co-parent could not be loaded." };

  const replaced = await admin.rpc("replace_case_coparent", {
    p_case_id: input.caseId,
    p_actor_id: input.viewerId,
    p_expected_member_id: (input.expectedCurrentMemberId ?? "").trim(),
    p_first_name: normalized.identity.firstName,
    p_last_name: normalized.identity.lastName,
    p_display_name: normalized.identity.displayName,
    p_external_email: normalized.identity.externalEmail,
    p_author_name: normalized.identity.civilCommunicatorAuthorName,
    p_message_ids: [...new Set((input.testMessageIds ?? []).map((value) => value.trim()).filter(Boolean))],
    p_document_ids: [...new Set((input.testDocumentIds ?? []).map((value) => value.trim()).filter(Boolean))],
  });
  if (replaced.error) {
    if (missingCoparentMigration(replaced.error.message)) {
      return {
        ok: false,
        status: 409,
        error: "Apply the co-parent identity migration before replacing a co-parent.",
      };
    }
    if (/current co-parent changed|family account owner/i.test(replaced.error.message)) {
      return { ok: false, status: 409, error: replaced.error.message };
    }
    return { ok: false, status: 500, error: replaced.error.message };
  }
  const payload = (replaced.data ?? {}) as {
    replacement_member_id?: string;
    excluded_messages?: number;
    excluded_documents?: number;
  };
  const membersAfter = await loadCaseParentMembers(admin, input.caseId);
  const created = membersAfter.find((row) => row.id === payload.replacement_member_id) ?? activeCoparentMember(membersAfter, input.viewerId);
  const coparent = presentCoparentIdentity(created);
  if (!coparent) return { ok: false, status: 500, error: "The replacement co-parent could not be saved." };
  return {
    ok: true,
    previous,
    coparent,
    excludedMessages: Number(payload.excluded_messages ?? 0),
    excludedDocuments: Number(payload.excluded_documents ?? 0),
  };
}
