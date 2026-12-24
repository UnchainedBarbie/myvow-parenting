import type { SupabaseClient } from "@supabase/supabase-js";
import { COOL_OFF_SEND_PAUSED, loadActiveCoolOff } from "@/lib/communication/cool-off";

type Admin = Pick<SupabaseClient, "from">;

export async function ordinarySendBlocked(
  admin: Admin,
  input: { userId: string; conversationId?: string | null; urgent?: boolean }
): Promise<string | null> {
  if (!input.urgent) {
    const coolOff = await loadActiveCoolOff(admin, input.userId);
    if (coolOff) return COOL_OFF_SEND_PAUSED;
  }
  const conversationId = (input.conversationId ?? "").trim();
  if (!conversationId) return null;
  const { data: pause } = await admin
    .from("structured_pauses")
    .select("id, mode, created_by")
    .eq("conversation_id", conversationId)
    .gt("ends_at", new Date().toISOString())
    .order("ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!pause) return null;
  const row = pause as { mode?: string | null; created_by?: string | null };
  const blocked =
    row.mode === "auto" ||
    row.mode === "user_mutual" ||
    (row.mode === "user_unilateral" && row.created_by === input.userId);
  if (!blocked) return null;
  return "This conversation is paused. It will reopen at the scheduled time.";
}
