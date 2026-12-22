import type { getServiceRoleClient } from "@/lib/supabase/server";
import type { CivilCommunicatorClassification } from "@/lib/civil-communicator/classify";

type Admin = ReturnType<typeof getServiceRoleClient>;

/**
 * Reconcile a Civil Communicator notice with an existing official communication.
 * Matching uses a labeled Communication ID only. Acceptance is not delivery.
 * Rejected communications are not treated as received by the co-parent.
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
): Promise<{ matchedMessageId: string | null; revisedWordingAvailable: boolean }> {
  const commId = (input.classification.commId ?? "").trim();
  let matchedMessageId: string | null = null;
  if (commId) {
    const matched = await admin
      .from("messages")
      .select("id, direction, delivery_status")
      .eq("case_id", input.caseId)
      .eq("external_comm_id", commId)
      .neq("id", input.noticeMessageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    matchedMessageId = ((matched.data as { id?: string } | null)?.id ?? "").trim() || null;
  }

  if (!matchedMessageId) {
    const latestOutgoing = await admin
      .from("messages")
      .select("id")
      .eq("case_id", input.caseId)
      .eq("conversation_id", input.conversationId)
      .eq("direction", "outgoing")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    matchedMessageId = ((latestOutgoing.data as { id?: string } | null)?.id ?? "").trim() || null;
  }

  if (matchedMessageId && commId) {
    await admin
      .from("messages")
      .update({ external_comm_id: commId })
      .eq("id", matchedMessageId)
      .is("external_comm_id", null);
  }

  const revisedWordingAvailable =
    input.classification.kind === "revised" && input.noticeBody.trim().length > 0;

  return { matchedMessageId, revisedWordingAvailable };
}
