export function conversationDeleteDecision(messageCount: number): {
  allowed: boolean;
  reason: string | null;
} {
  if (messageCount > 0) {
    return {
      allowed: false,
      reason: "Conversations with official messages cannot be deleted. Archive the conversation instead.",
    };
  }
  return { allowed: true, reason: null };
}
