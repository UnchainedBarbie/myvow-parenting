import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";

type Admin = ReturnType<typeof getServiceRoleClient>;

export async function loadGmailAllowlist(
  admin: Admin,
  caseId: string
): Promise<{ emails: string[]; civilCommunicator: string[] }> {
  const members = await admin.from("case_member_emails").select("email").eq("case_id", caseId);
  const emails = new Set(
    ((members.data ?? []) as { email?: string }[])
      .map((row) => (row.email ?? "").trim().toLowerCase())
      .filter(Boolean)
  );
  const civil = await admin.from("civil_communicator_senders").select("email").eq("case_id", caseId);
  const civilCommunicator: string[] = [];
  if (!civil.error) {
    for (const row of (civil.data ?? []) as { email?: string }[]) {
      const email = (row.email ?? "").trim().toLowerCase();
      if (!email) continue;
      civilCommunicator.push(email);
      emails.add(email);
    }
  } else if (!isMissingRelation(civil.error)) {
    throw new Error(civil.error.message);
  }
  return { emails: [...emails], civilCommunicator };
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
