import type { getServiceRoleClient } from "@/lib/supabase/server";
import { EVIDENCE_BUCKET, loadApprovedSnapshot, loadCapturedOriginal } from "@/lib/evidence/store";
import { evidenceHashMatches } from "@/lib/evidence/hash";
import type { SupportingFile } from "@/lib/reports/embed-attachments";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type OriginalSourceRequest = {
  messageId: string;
  recordLabel: string;
  direction: "incoming" | "outgoing" | "unknown";
  caseId: string;
};

/**
 * Retrieve the same captured originals and approved snapshots used by Messages and Sage.
 * Callers pass the messages in an export, including one conversation or several.
 */
export async function loadOriginalSourceFilesForMessages(
  admin: Admin,
  rows: { id: string; number: string; direction: "incoming" | "outgoing" | "unknown" }[]
): Promise<SupportingFile[]> {
  if (rows.length === 0) return [];
  const { data } = await admin
    .from("messages")
    .select("id, case_id, direction")
    .in(
      "id",
      rows.map((row) => row.id)
    );
  const byId = new Map(
    ((data ?? []) as { id: string; case_id?: string | null; direction?: string | null }[]).map((row) => [
      row.id,
      row,
    ])
  );
  return loadOriginalSourceFiles(
    admin,
    rows.flatMap((row) => {
      const stored = byId.get(row.id);
      const caseId = stored?.case_id?.trim();
      if (!caseId) return [];
      const direction =
        row.direction === "outgoing" || stored?.direction === "outgoing"
          ? "outgoing"
          : row.direction === "incoming" || stored?.direction === "incoming"
            ? "incoming"
            : "unknown";
      return [{ messageId: row.id, recordLabel: row.number, direction, caseId }];
    })
  );
}

export async function loadOriginalSourceFiles(
  admin: Admin,
  messages: OriginalSourceRequest[]
): Promise<SupportingFile[]> {
  const files: SupportingFile[] = [];
  for (const message of messages) {
    const original = await loadCapturedOriginal(admin, {
      caseId: message.caseId,
      messageId: message.messageId,
    });
    if (original.available) {
      files.push(
        await downloadedEvidenceFile(admin, {
          key: `${message.messageId}:original`,
          recordLabel: message.recordLabel,
          fileName: `${message.recordLabel}-original.eml`,
          documentLabel: "Original email",
          storagePath: original.storagePath,
          storedSha256: original.sha256,
        })
      );
    }
    if (message.direction !== "outgoing") continue;
    const snapshot = await loadApprovedSnapshot(admin, {
      caseId: message.caseId,
      messageId: message.messageId,
    });
    if (!snapshot.available) continue;
    files.push(
      await downloadedEvidenceFile(admin, {
        key: `${message.messageId}:snapshot`,
        recordLabel: message.recordLabel,
        fileName: `${message.recordLabel}-approved-snapshot.eml`,
        documentLabel: "Approved snapshot",
        storagePath: snapshot.storagePath,
        storedSha256: snapshot.sha256,
      })
    );
  }
  return files;
}

async function downloadedEvidenceFile(
  admin: Admin,
  input: {
    key: string;
    recordLabel: string;
    fileName: string;
    documentLabel: string;
    storagePath: string;
    storedSha256: string | null;
  }
): Promise<SupportingFile> {
  const downloaded = await admin.storage.from(EVIDENCE_BUCKET).download(input.storagePath);
  if (downloaded.error || !downloaded.data) {
    return {
      key: input.key,
      records: [input.recordLabel],
      documentLabel: input.documentLabel,
      fileName: input.fileName,
      mimeType: "message/rfc822",
      bytes: null,
      unavailableReason: "The stored evidence file could not be downloaded.",
    };
  }
  const bytes = Buffer.from(await downloaded.data.arrayBuffer());
  const checked = evidenceHashMatches(bytes, input.storedSha256);
  if (!checked.matches) {
    return {
      key: input.key,
      records: [input.recordLabel],
      documentLabel: input.documentLabel,
      fileName: input.fileName,
      mimeType: "message/rfc822",
      bytes: null,
      unavailableReason: "The stored evidence file does not match its recorded SHA-256 hash.",
    };
  }
  return {
    key: input.key,
    records: [input.recordLabel],
    documentLabel: input.documentLabel,
    fileName: input.fileName,
    mimeType: "message/rfc822",
    bytes,
    unavailableReason: null,
  };
}
