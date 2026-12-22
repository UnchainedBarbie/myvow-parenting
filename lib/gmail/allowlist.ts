import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";
import { CIVIL_COMMUNICATOR_SERVICE_ADDRESSES } from "@/lib/civil-communicator/parse";

type Admin = ReturnType<typeof getServiceRoleClient>;

export async function loadGmailAllowlist(
  admin: Admin,
  caseId: string
): Promise<{ emails: string[]; civilCommunicator: string[] }> {
  const parentRows = await admin
    .from("case_members")
    .select("id, external_email, invited_email, membership_status, role")
    .eq("case_id", caseId)
    .eq("role", "parent");
  const activeMemberIds = new Set(
    ((parentRows.data ?? []) as {
      id?: string | null;
      membership_status?: string | null;
    }[])
      .filter((row) => (row.membership_status ?? "active") !== "replaced")
      .map((row) => (row.id ?? "").trim())
      .filter(Boolean)
  );
  const members = await admin.from("case_member_emails").select("email, case_member_id").eq("case_id", caseId);
  const emails = new Set(
    ((members.data ?? []) as { email?: string; case_member_id?: string | null }[])
      .filter((row) => activeMemberIds.size === 0 || activeMemberIds.has((row.case_member_id ?? "").trim()))
      .map((row) => (row.email ?? "").trim().toLowerCase())
      .filter(Boolean)
  );
  for (const row of (parentRows.data ?? []) as {
    external_email?: string | null;
    invited_email?: string | null;
    membership_status?: string | null;
  }[]) {
    if ((row.membership_status ?? "active") === "replaced") continue;
    for (const value of [row.external_email, row.invited_email]) {
      const email = (value ?? "").trim().toLowerCase();
      if (email) emails.add(email);
    }
  }
  const civil = await admin.from("civil_communicator_senders").select("email").eq("case_id", caseId);
  const civilCommunicator = new Set<string>(CIVIL_COMMUNICATOR_SERVICE_ADDRESSES);
  if (!civil.error) {
    for (const row of (civil.data ?? []) as { email?: string }[]) {
      const email = (row.email ?? "").trim().toLowerCase();
      if (!email) continue;
      civilCommunicator.add(email);
    }
  } else if (!isMissingRelation(civil.error)) {
    throw new Error(civil.error.message);
  }
  for (const email of civilCommunicator) emails.add(email);
  return { emails: [...emails], civilCommunicator: [...civilCommunicator] };
}

export function gmailAllowlistQuery(emails: string[]): string | null {
  const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (unique.length === 0) return null;
  const query = unique.map((email) => `from:${email}`).join(" OR ");
  return unique.length === 1 ? query : `(${query})`;
}

export function extractMailbox(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const bracket = raw.match(/<([^>]+)>/);
  const email = (bracket ? bracket[1] : raw).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
