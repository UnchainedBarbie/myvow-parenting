export type SourceStatus =
  | "captured_original"
  | "approved_snapshot"
  | "stored_text_only"
  | "source_unavailable";

/** A transmitted or received original outranks an approved snapshot. */
export function deriveRecordStatus(input: {
  hasCapturedOriginal: boolean;
  hasApprovedSnapshot: boolean;
  hasStoredText: boolean;
}): SourceStatus {
  if (input.hasCapturedOriginal) return "captured_original";
  if (input.hasApprovedSnapshot) return "approved_snapshot";
  if (input.hasStoredText) return "stored_text_only";
  return "source_unavailable";
}

export function originalEmailAvailable(status: SourceStatus | string | null | undefined): boolean {
  return status === "captured_original";
}

export function approvedSnapshotAvailable(input: {
  hasApprovedSnapshot: boolean;
}): boolean {
  return input.hasApprovedSnapshot;
}
