/**
 * Private presentation during a cool-off break.
 * Incoming messages stay stored, processed, and reportable. This only decides
 * what the parent's ordinary screens show until the break ends or they choose to look.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadActiveCoolOff } from "@/lib/communication/cool-off";
import { looksPotentiallyUrgent } from "@/lib/communication/urgent";

type Admin = Pick<SupabaseClient, "from">;

export type BreakHold = {
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  heldConversationIds: string[];
  urgentConversationIds: string[];
  heldMessageIds: string[];
  urgentMessageIds: string[];
};

const EMPTY_HOLD: BreakHold = {
  active: false,
  startsAt: null,
  endsAt: null,
  heldConversationIds: [],
  urgentConversationIds: [],
  heldMessageIds: [],
  urgentMessageIds: [],
};

export function wantsHeldCommunications(value: string | null | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

export function incomingMessageIsUrgent(message: {
  original_content?: string | null;
  is_emergency?: boolean | null;
}): boolean {
  return message.is_emergency === true || looksPotentiallyUrgent(message.original_content);
}

export function conversationIsHeld(hold: BreakHold, conversationId: string | null | undefined): boolean {
  const id = (conversationId ?? "").trim();
  return hold.active && Boolean(id) && hold.heldConversationIds.includes(id);
}

export function messageIsHeld(hold: BreakHold, messageId: string | null | undefined): boolean {
  const id = (messageId ?? "").trim();
  return hold.active && Boolean(id) && hold.heldMessageIds.includes(id);
}

export function sessionIsHeld(
  hold: BreakHold,
  session: { conversation_id?: string | null }
): boolean {
  return conversationIsHeld(hold, session.conversation_id);
}

export async function loadBreakHold(
  admin: Admin,
  userId: string,
  now = new Date()
): Promise<BreakHold> {
  const coolOff = await loadActiveCoolOff(admin, userId, now);
  const startsAt = (coolOff?.starts_at ?? "").trim();
  if (!coolOff || !startsAt) return EMPTY_HOLD;

  const { data: memberships } = await admin.from("case_members").select("case_id").eq("user_id", userId);
  const caseIds = [
    ...new Set(
      ((memberships ?? []) as { case_id?: string | null }[])
        .map((row) => (row.case_id ?? "").trim())
        .filter(Boolean)
    ),
  ];
  if (caseIds.length === 0) {
    return { ...EMPTY_HOLD, active: true, startsAt, endsAt: coolOff.ends_at };
  }

  const { data: rows } = await admin
    .from("messages")
    .select("id, conversation_id, sender_id, direction, original_content, is_emergency, created_at")
    .in("case_id", caseIds)
    .eq("direction", "incoming")
    .gte("created_at", startsAt);

  const heldConversations = new Set<string>();
  const urgentConversations = new Set<string>();
  const heldMessageIds: string[] = [];
  const urgentMessageIds: string[] = [];

  for (const row of (rows ?? []) as {
    id?: string;
    conversation_id?: string | null;
    sender_id?: string | null;
    original_content?: string | null;
    is_emergency?: boolean | null;
    created_at?: string | null;
  }[]) {
    const messageId = (row.id ?? "").trim();
    const conversationId = (row.conversation_id ?? "").trim();
    if (!messageId || !conversationId) continue;
    if ((row.sender_id ?? "").trim() === userId) continue;
    if ((row.created_at ?? "") < startsAt) continue;
    if (incomingMessageIsUrgent(row)) {
      urgentMessageIds.push(messageId);
      urgentConversations.add(conversationId);
      continue;
    }
    heldMessageIds.push(messageId);
    heldConversations.add(conversationId);
  }

  for (const conversationId of urgentConversations) heldConversations.delete(conversationId);

  return {
    active: true,
    startsAt,
    endsAt: coolOff.ends_at,
    heldConversationIds: [...heldConversations],
    urgentConversationIds: [...urgentConversations],
    heldMessageIds,
    urgentMessageIds,
  };
}

type BreakPreviewMessage = {
  id: string;
  created_at: string;
  direction?: string | null;
  read_at?: string | null;
  original_content?: string | null;
  ai_rewritten_content?: string | null;
};

export function quietHeldConversation<T extends {
  id: string;
  created_at?: string;
  last_message_preview: string;
  last_message_created_at: string | null;
  unread_count: number;
  updated_at: string;
}>(
  summary: T,
  hold: BreakHold,
  messages: BreakPreviewMessage[],
  previewOf: (messages: BreakPreviewMessage[]) => { preview: string; created_at: string | null }
): T {
  if (!conversationIsHeld(hold, summary.id) || !hold.startsAt) return summary;
  const earlier = messages.filter((message) => message.created_at < hold.startsAt!);
  const latest = previewOf(earlier);
  const unreadCount = earlier.filter(
    (message) => message.direction === "incoming" && message.read_at == null
  ).length;
  return {
    ...summary,
    last_message_preview: latest.preview,
    last_message_created_at: latest.created_at,
    unread_count: unreadCount,
    updated_at: latest.created_at ?? summary.created_at ?? summary.updated_at,
  };
}
