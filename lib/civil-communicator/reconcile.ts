import type { getServiceRoleClient } from "@/lib/supabase/server";
import type { CivilCommunicatorClassification } from "@/lib/civil-communicator/classify";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type CivilReconcileResult = {
  matchedMessageId: string | null;
  ambiguous: boolean;
  revisedWordingAvailable: boolean;
};

/**
 * Match a labeled Comm ID to stored communications.
 * Missing, unmatched, or duplicate identifiers stay unmatched and need review.
 */
export function civilCommunicatorMatchDecision(
  commId: string | null | undefined,
  matchedIds: string[]
): { matchedMessageId: string | null; ambiguous: boolean } {
  const id = (commId ?? "").trim();
  const ids = [...new Set(matchedIds.map((value) => value.trim()).filter(Boolean))];
  if (!id || ids.length !== 1) {
    return { matchedMessageId: null, ambiguous: true };
  }
  return { matchedMessageId: ids[0] ?? null, ambiguous: false };
}

export function civilCommunicatorAuthorIds(
  authorName: string | null | undefined,
  members: {
    id?: string | null;
    user_id?: string | null;
    display_name?: string | null;
    invited_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    civil_communicator_author_name?: string | null;
    membership_status?: string | null;
  }[]
): string[] {
  const author = (authorName ?? "").trim().toLowerCase();
  if (!author) return [];
  return [
    ...new Set(
      members
        .filter((row) => (row.membership_status ?? "active") !== "replaced")
        .filter((row) => {
          const names = [
            row.civil_communicator_author_name,
            row.display_name,
            row.invited_name,
            [row.first_name, row.last_name].filter(Boolean).join(" "),
            row.first_name,
          ]
            .map((value) => (value ?? "").trim().toLowerCase())
            .filter(Boolean);
          return names.some((name) => name === author || name.split(/\s+/)[0] === author);
        })
        .map((row) => (row.user_id ?? "").trim() || `member:${row.id ?? ""}`)
        .filter((value) => value && value !== "member:")
    ),
  ];
}

/**
 * Reconcile a Civil Communicator notice with an existing official communication.
 * Matching uses a labeled Comm ID only. Conversation ID is a different identifier.
 * If more than one communication shares that Comm ID, the notice stays unmatched.
 */
export async function reconcileCivilCommunicatorReview(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string;
    noticeMessageId: string;
    classification: CivilCommunicatorClassification;
    noticeBody: string;
  }
): Promise<CivilReconcileResult> {
  const commId = (input.classification.commId ?? "").trim();
  let ids: string[] = [];

  if (commId) {
    const matched = await admin
      .from("messages")
      .select("id, record_exclusion_reason")
      .eq("case_id", input.caseId)
      .eq("external_comm_id", commId)
      .neq("id", input.noticeMessageId)
      .limit(8);
    ids = ((matched.data ?? []) as { id?: string; record_exclusion_reason?: string | null }[])
      .filter((row) => !(row.record_exclusion_reason ?? "").trim())
      .map((row) => (row.id ?? "").trim())
      .filter(Boolean);
  }
  const decision = civilCommunicatorMatchDecision(commId, ids);
  const matchedMessageId = decision.matchedMessageId;
  const ambiguous = decision.ambiguous;

  const parsed = input.classification.parsed;
  const revisedWordingAvailable = Boolean(
    parsed?.forwardedWording &&
      (input.classification.kind === "revised" || parsed.minorRevision)
  );

  return { matchedMessageId, ambiguous, revisedWordingAvailable };
}

export async function resolveCivilCommunicatorAuthor(
  admin: Admin,
  input: { caseId: string; authorName: string | null }
): Promise<{ userId: string | null; ambiguous: boolean }> {
  if (!(input.authorName ?? "").trim()) return { userId: null, ambiguous: true };
  const detailed = await admin
    .from("case_members")
    .select("id, user_id, display_name, invited_name, first_name, last_name, civil_communicator_author_name, membership_status")
    .eq("case_id", input.caseId)
    .eq("role", "parent");
  const members = detailed.error
    ? await admin
        .from("case_members")
        .select("id, user_id, display_name, invited_name")
        .eq("case_id", input.caseId)
        .eq("role", "parent")
    : detailed;
  const matches = civilCommunicatorAuthorIds(
    input.authorName,
    (members.data ?? []) as {
      id?: string | null;
      user_id?: string | null;
      display_name?: string | null;
      invited_name?: string | null;
      first_name?: string | null;
      last_name?: string | null;
      civil_communicator_author_name?: string | null;
      membership_status?: string | null;
    }[]
  );
  if (matches.length === 1 && !matches[0]?.startsWith("member:")) {
    return { userId: matches[0] ?? null, ambiguous: false };
  }
  if (matches.length === 1) return { userId: null, ambiguous: false };
  return { userId: null, ambiguous: true };
}
