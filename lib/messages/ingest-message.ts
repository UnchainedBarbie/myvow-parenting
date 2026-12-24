import { getServiceRoleClient } from "@/lib/supabase/server";
import { ensureEvidenceRecord } from "@/lib/evidence/store";
import { mediateIncomingMessage } from "@/lib/ai/mediate";
import { estimateIntensity } from "@/lib/sage/intensity";

export type IngestDeliveryStatus = "delivered" | "buffered" | "pending";

export async function ingestMessage(input: {
  case_id: string;
  original_content: string;
  conversation_id: string;
  sender_id?: string | null;
  sender_external_email?: string | null;
  recipient_email?: string | null;
  recipient_cc?: string | null;
  is_emergency?: boolean;
  email_message_id?: string | null;
  has_attachments?: boolean;
}): Promise<{ message_id: string; created: boolean; delivery_status: IngestDeliveryStatus }> {
  const {
    case_id,
    sender_id,
    sender_external_email,
    recipient_email,
    recipient_cc,
    original_content,
    conversation_id,
    is_emergency,
    email_message_id,
    has_attachments,
  } = input;

  if (!case_id || !original_content) {
    throw new Error("Missing case_id or original_content");
  }

  const emailMessageId =
    typeof email_message_id === "string" && email_message_id.trim()
      ? email_message_id.trim()
      : null;

  const admin = getServiceRoleClient();

  if (emailMessageId) {
    const { data: existingRows, error: existingErr } = await admin
      .from("messages")
      .select("id, delivery_status")
      .eq("case_id", case_id)
      .eq("email_message_id", emailMessageId)
      .limit(1);

    if (existingErr) {
      throw new Error(existingErr.message);
    }

    const existing = (existingRows ?? [])[0] as
      | { id: string; delivery_status: string | null }
      | undefined;
    if (existing) {
      return {
        message_id: existing.id,
        created: false,
        delivery_status: asDeliveryStatus(existing.delivery_status),
      };
    }
  }

  const result = await mediateIncomingMessage(original_content);
  const contentForIntensity = result.ai_rewritten_content ?? original_content;
  const { score, flag } = estimateIntensity(contentForIntensity);

  // Receipt is independent of private hours, cool-off, and notification timing.
  const deliveryStatus: IngestDeliveryStatus = "delivered";
  const deliveredAt: string | null = new Date().toISOString();

  const insertRow: Record<string, unknown> = {
    case_id,
    conversation_id: conversation_id ?? null,
    direction: "incoming",
    sender_id: sender_id ?? null,
    sender_external_email: sender_external_email ?? null,
    original_content,
    ai_rewritten_content: result.ai_rewritten_content,
    ai_classification: result.ai_classification,
    ai_confidence_score: result.ai_confidence_score,
    emotional_intensity_score: result.emotional_intensity_score,
    category: result.category ?? null,
    sub_category: result.sub_category ?? null,
    current_status: "delivered",
    delivery_status: deliveryStatus,
    delivered_at: deliveredAt,
    intensity_score: score,
    intensity_flag: flag,
    is_emergency: is_emergency ?? false,
    email_message_id: emailMessageId,
    has_attachments: has_attachments ?? false,
  };
  const recipientEmail = recipient_email?.trim() || "";
  const recipientCc = recipient_cc?.trim() || "";
  if (recipientEmail) insertRow.recipient_email = recipientEmail;
  if (recipientCc) insertRow.recipient_cc = recipientCc;
  // Live messages has no deliver_at until 20260304153000 is applied.
  // Omitting a null is the same as writing null once the column exists.
  let { data: message, error: msgError } = await admin
    .from("messages")
    .insert(insertRow)
    .select("id")
    .single();
  if (
    msgError &&
    /recipient_email|recipient_cc/.test(msgError.message) &&
    ("recipient_email" in insertRow || "recipient_cc" in insertRow)
  ) {
    delete insertRow.recipient_email;
    delete insertRow.recipient_cc;
    const retry = await admin.from("messages").insert(insertRow).select("id").single();
    message = retry.data;
    msgError = retry.error;
  }
  if (msgError || !message) {
    throw new Error(msgError?.message ?? "Failed to insert message");
  }
  for (const f of result.flags) {
    await admin.from("message_flags").insert({
      message_id: message.id,
      case_id,
      flag_type: f.flag_type,
      description: f.description,
      ai_confidence: f.confidence,
    });
  }
  await ensureEvidenceRecord(admin, {
    caseId: case_id,
    conversationId: conversation_id,
    messageId: message.id as string,
    sourceStatus: "stored_text_only",
  });
  return {
    message_id: message.id as string,
    created: true,
    delivery_status: deliveryStatus,
  };
}

function asDeliveryStatus(value: string | null | undefined): IngestDeliveryStatus {
  if (value === "buffered" || value === "pending" || value === "delivered") return value;
  return "delivered";
}
