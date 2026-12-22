import type { CommunicationRecordModel } from "@/lib/reports/communication-record";
import type { SupportingFile } from "@/lib/reports/embed-attachments";
import { sha256Hex } from "@/lib/evidence/hash";

export function evidencePackageIndex(input: {
  model: CommunicationRecordModel;
  files: SupportingFile[];
  transcriptPages: number | null;
  messagePages?: Record<string, number> | null;
}): string {
  const lines = [
    "MyVow Parenting evidence package index",
    `Case: ${input.model.caseLabel}`,
    `Generated: ${input.model.generatedLabel}`,
    input.transcriptPages != null ? `Transcript pages: ${input.transcriptPages}` : "Transcript: not included",
    "",
    "Communication ID | Message ID | Transcript page | Source files",
  ];
  for (const row of input.model.rows) {
    const files = input.files.filter((file) => file.records.includes(row.number));
    const names =
      files.length === 0
        ? "Original email unavailable"
        : files
            .map((file) => {
              if (!file.bytes || file.unavailableReason) {
                return `${file.fileName} (unavailable)`;
              }
              return `${file.fileName} SHA-256 ${sha256Hex(file.bytes)}`;
            })
            .join("; ");
    const page = input.messagePages?.[row.number];
    const pageLabel = page != null ? `page ${page}` : input.transcriptPages != null ? "page unavailable" : "not included";
    lines.push(`${row.number} | ${row.id} | ${pageLabel} | ${names}`);
  }
  lines.push("");
  lines.push(
    "Original communications are the stored message text and any captured source files. AI interpretations and private Sage discussions are not included."
  );
  return lines.join("\n");
}

export function sourcePackageFiles(files: SupportingFile[]): { name: string; buffer: Buffer }[] {
  return files
    .filter((file) => file.bytes && file.bytes.length > 0 && !file.unavailableReason)
    .map((file) => ({
      name: file.fileName,
      buffer: file.bytes as Buffer,
    }));
}
