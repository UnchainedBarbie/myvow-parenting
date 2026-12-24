import type { getServiceRoleClient } from "@/lib/supabase/server";
import {
  activeCoparentMember,
  isReservedCommunicationAddress,
  loadCaseParentMembers,
} from "@/lib/cases/coparent-identity";
import { normalizeMemberEmail, registerCaseMemberEmail } from "@/lib/cases/register-member-email";

type Admin = ReturnType<typeof getServiceRoleClient>;

export const COPARENT_EMAIL_CONFIRMATION_REQUIRED =
  "Confirm the outgoing recipient change before this address is saved.";

export async function currentOrdinaryCoparentEmail(
  admin: Admin,
  caseId: string,
  memberId: string,
  externalEmail: string | null | undefined
): Promise<string | null> {
  const external = normalizeMemberEmail(externalEmail);
  if (external) return external;
  const { data } = await admin
    .from("case_member_emails")
    .select("email, is_reply")
    .eq("case_id", caseId)
    .eq("case_member_id", memberId);
  const rows = (data ?? []) as { email?: string | null; is_reply?: boolean | null }[];
  const reply = rows.find((row) => row.is_reply === true);
  return normalizeMemberEmail(reply?.email) || normalizeMemberEmail(rows[0]?.email);
}

export async function saveOrdinaryCoparentEmail(
  admin: Admin,
  input: { caseId: string; viewerId: string; email: string | null; confirm: boolean }
): Promise<
  | { ok: true; email: string | null; previousEmail: string | null; unchanged: boolean }
  | { ok: false; status: number; error: string }
> {
  if (input.confirm !== true) {
    return { ok: false, status: 409, error: COPARENT_EMAIL_CONFIRMATION_REQUIRED };
  }
  const members = await loadCaseParentMembers(admin, input.caseId);
  const current = activeCoparentMember(members, input.viewerId);
  const memberId = (current?.id ?? "").trim();
  if (!memberId) return { ok: false, status: 404, error: "No active co-parent is configured." };

  const next = input.email === null ? null : normalizeMemberEmail(input.email);
  if (input.email !== null && !next) return { ok: false, status: 400, error: "Enter a valid email address." };
  if (next && isReservedCommunicationAddress(next)) {
    return { ok: false, status: 400, error: "That address is reserved for Civil Communicator." };
  }

  const previous = await currentOrdinaryCoparentEmail(admin, input.caseId, memberId, current?.external_email);
  if (previous === next) return { ok: true, email: next, previousEmail: previous, unchanged: true };

  if (next) {
    const owner = await admin
      .from("case_member_emails")
      .select("case_member_id")
      .eq("case_id", input.caseId)
      .eq("email", next)
      .maybeSingle();
    const ownerId = ((owner.data as { case_member_id?: string | null } | null)?.case_member_id ?? "").trim();
    if (ownerId && ownerId !== memberId) {
      return { ok: false, status: 409, error: "That email already belongs to another family member." };
    }
    const viewer = members.find((row) => (row.user_id ?? "").trim() === input.viewerId);
    const viewerId = (viewer?.id ?? "").trim();
    const viewerRegistered = viewerId
      ? await admin.from("case_member_emails").select("email").eq("case_id", input.caseId).eq("case_member_id", viewerId)
      : { data: [] };
    const viewerEmails = [
      viewer?.external_email,
      viewer?.invited_email,
      ...((viewerRegistered.data ?? []) as { email?: string | null }[]).map((row) => row.email),
    ]
      .map((value) => normalizeMemberEmail(value))
      .filter(Boolean);
    if (viewerEmails.includes(next)) {
      return { ok: false, status: 400, error: "Use the co-parent's address, not your own login email." };
    }
    const civil = await admin.from("civil_communicator_senders").select("email").eq("case_id", input.caseId);
    const civilEmails = ((civil.data ?? []) as { email?: string | null }[])
      .map((row) => normalizeMemberEmail(row.email))
      .filter(Boolean);
    if (civilEmails.includes(next)) {
      return { ok: false, status: 400, error: "That address is reserved for Civil Communicator." };
    }
  }

  if (next) {
    const saved = await registerCaseMemberEmail(admin, {
      caseId: input.caseId,
      caseMemberId: memberId,
      email: next,
    });
    if (!saved.ok) return { ok: false, status: 409, error: saved.message };
  }

  const updated = await admin
    .from("case_members")
    .update({ external_email: next })
    .eq("id", memberId)
    .eq("case_id", input.caseId);
  if (updated.error) return { ok: false, status: 500, error: updated.error.message };

  if (!next) {
    await admin.from("case_member_emails").delete().eq("case_id", input.caseId).eq("case_member_id", memberId);
  } else if (previous && previous !== next) {
    await admin
      .from("case_member_emails")
      .delete()
      .eq("case_id", input.caseId)
      .eq("case_member_id", memberId)
      .eq("email", previous);
  }

  return { ok: true, email: next, previousEmail: previous, unchanged: false };
}
