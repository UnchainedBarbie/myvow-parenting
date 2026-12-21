export function officialAttachmentDeleteDecision(linkedToOfficialMessage: boolean): {
  allowed: boolean;
  reason: string | null;
} {
  if (linkedToOfficialMessage) {
    return {
      allowed: false,
      reason: "Files attached to official communications cannot be deleted.",
    };
  }
  return { allowed: true, reason: null };
}

export function evidenceAttachmentReadable(input: {
  deletedAt: string | null | undefined;
  linkedToOfficialMessage: boolean;
}): boolean {
  if (input.linkedToOfficialMessage) return true;
  return !input.deletedAt;
}
