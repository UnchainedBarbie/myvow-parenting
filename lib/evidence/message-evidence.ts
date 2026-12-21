export type EvidenceDirection = "incoming" | "outgoing";

export type EvidenceAvailability = {
  direction: EvidenceDirection;
  originalAvailable: boolean;
  snapshotAvailable: boolean;
  attachmentCount: number;
};

export function originalEmailAction(available: boolean): { label: string; enabled: boolean } {
  if (available) return { label: "Download Original Email (.eml)", enabled: true };
  return { label: "Original email unavailable", enabled: false };
}

export function evidenceActions(input: EvidenceAvailability): {
  original: { label: string; enabled: boolean };
  attachments: boolean;
  snapshot: { label: string; enabled: boolean } | null;
} {
  return {
    original: originalEmailAction(input.originalAvailable),
    attachments: input.attachmentCount > 0,
    snapshot:
      input.direction === "outgoing"
        ? input.snapshotAvailable
          ? { label: "Download Approved Snapshot", enabled: true }
          : { label: "Approved snapshot unavailable", enabled: false }
        : null,
  };
}

export function sourceEvidenceLabel(status: string | null | undefined): string {
  switch ((status ?? "").trim().toLowerCase()) {
    case "captured_original":
      return "Captured original email";
    case "approved_snapshot":
      return "Approved snapshot";
    case "stored_text_only":
      return "Stored message text";
    default:
      return "Original email unavailable";
  }
}
