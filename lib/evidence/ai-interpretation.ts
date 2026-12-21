import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";

type Admin = ReturnType<typeof getServiceRoleClient>;

/**
 * Corrects an AI interpretation without touching original_content.
 * The database trigger appends a version row for every interpretation change.
 */
export async function correctAiInterpretation(
  admin: Admin,
  input: {
    messageId: string;
    caseId: string;
    aiRewrittenContent: string;
    aiClassification?: string | null;
  }
): Promise<{ ok: true } | { missing: true } | { error: string }> {
  const updates: Record<string, unknown> = {
    ai_rewritten_content: input.aiRewrittenContent,
  };
  if (input.aiClassification !== undefined) {
    updates.ai_classification = input.aiClassification;
  }
  const updated = await admin
    .from("messages")
    .update(updates)
    .eq("id", input.messageId)
    .eq("case_id", input.caseId);
  if (updated.error) {
    if (isMissingRelation(updated.error)) return { missing: true };
    return { error: updated.error.message };
  }
  return { ok: true };
}
