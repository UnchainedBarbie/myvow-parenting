import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";
import { sha256Hex } from "@/lib/evidence/hash";
import {
  deriveRecordStatus,
  type SourceStatus,
} from "@/lib/evidence/source-status";

type Admin = ReturnType<typeof getServiceRoleClient>;

export const EVIDENCE_BUCKET = "evidence";
export type { SourceStatus };

export async function ensureEvidenceRecord(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string | null;
    messageId: string;
    sourceStatus: SourceStatus;
    retentionClass?: "official_communication" | "platform_admin";
  }
): Promise<{ id: string } | { missing: true } | { error: string }> {
  const existing = await admin
    .from("evidence_records")
    .select("id, source_status")
    .eq("message_id", input.messageId)
    .maybeSingle();
  if (existing.error) {
    if (isMissingRelation(existing.error)) return { missing: true };
    return { error: existing.error.message };
  }
  if (existing.data?.id) {
    await refreshEvidenceRecordStatus(admin, existing.data.id as string);
    return { id: existing.data.id as string };
  }
  const inserted = await admin
    .from("evidence_records")
    .insert({
      case_id: input.caseId,
      conversation_id: input.conversationId,
      message_id: input.messageId,
      communication_id: input.messageId,
      retention_class: input.retentionClass ?? "official_communication",
      source_status: input.sourceStatus,
    })
    .select("id")
    .single();
  if (inserted.error) {
    if (isMissingRelation(inserted.error)) return { missing: true };
    return { error: inserted.error.message };
  }
  return { id: (inserted.data as { id: string }).id };
}

export async function refreshEvidenceRecordStatus(
  admin: Admin,
  recordId: string
): Promise<SourceStatus | { missing: true } | { error: string }> {
  const [sources, snapshots, record] = await Promise.all([
    admin
      .from("evidence_sources")
      .select("id")
      .eq("evidence_record_id", recordId)
      .eq("source_status", "captured_original")
      .limit(1),
    admin.from("evidence_snapshots").select("id").eq("evidence_record_id", recordId).limit(1),
    admin.from("evidence_records").select("id, message_id, source_status").eq("id", recordId).maybeSingle(),
  ]);
  if (sources.error && isMissingRelation(sources.error)) return { missing: true };
  if (sources.error) return { error: sources.error.message };
  if (snapshots.error) return { error: snapshots.error.message };
  if (record.error) return { error: record.error.message };
  const next = deriveRecordStatus({
    hasCapturedOriginal: (sources.data ?? []).length > 0,
    hasApprovedSnapshot: (snapshots.data ?? []).length > 0,
    hasStoredText: Boolean((record.data as { message_id?: string | null } | null)?.message_id),
  });
  if ((record.data as { source_status?: string } | null)?.source_status !== next) {
    const updated = await admin.from("evidence_records").update({ source_status: next }).eq("id", recordId);
    if (updated.error) return { error: updated.error.message };
  }
  return next;
}

export async function storeEvidenceBytes(
  admin: Admin,
  input: { caseId: string; path: string; bytes: Buffer; contentType: string }
): Promise<{ sha256: string } | { error: string }> {
  const sha256 = sha256Hex(input.bytes);
  const uploaded = await admin.storage.from(EVIDENCE_BUCKET).upload(input.path, input.bytes, {
    contentType: input.contentType,
    upsert: false,
  });
  if (uploaded.error && !/already exists|Duplicate/i.test(uploaded.error.message)) {
    return { error: uploaded.error.message };
  }
  return { sha256 };
}

export async function storeCapturedSource(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string | null;
    messageId: string;
    provider: string;
    providerMessageId: string | null;
    rfcMessageId: string | null;
    threadId: string | null;
    raw: Buffer;
    parties?: { role: "from" | "to" | "cc" | "reply_to"; address: string }[];
  }
): Promise<{ sourceId: string; recordId: string } | { missing: true } | { error: string }> {
  const record = await ensureEvidenceRecord(admin, {
    caseId: input.caseId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    sourceStatus: "captured_original",
  });
  if ("missing" in record || "error" in record) return record;

  const path = `${input.caseId}/${input.messageId}/${input.provider}-${input.providerMessageId ?? "source"}.eml`;
  const stored = await storeEvidenceBytes(admin, {
    caseId: input.caseId,
    path,
    bytes: input.raw,
    contentType: "message/rfc822",
  });
  if ("error" in stored) return stored;

  const inserted = await admin
    .from("evidence_sources")
    .insert({
      evidence_record_id: record.id,
      case_id: input.caseId,
      provider: input.provider,
      provider_message_id: input.providerMessageId,
      rfc_message_id: input.rfcMessageId,
      thread_id: input.threadId,
      storage_path: path,
      sha256: stored.sha256,
      source_status: "captured_original",
    })
    .select("id")
    .single();
  if (inserted.error) {
    if (/duplicate key/i.test(inserted.error.message)) {
      const existing = await admin
        .from("evidence_sources")
        .select("id")
        .eq("case_id", input.caseId)
        .eq("provider", input.provider)
        .eq("provider_message_id", input.providerMessageId)
        .maybeSingle();
      if (existing.data?.id) {
        await refreshEvidenceRecordStatus(admin, record.id);
        return { sourceId: existing.data.id as string, recordId: record.id };
      }
    }
    return { error: inserted.error.message };
  }
  const sourceId = (inserted.data as { id: string }).id;
  for (const party of input.parties ?? []) {
    await admin.from("evidence_parties").insert({
      evidence_source_id: sourceId,
      role: party.role,
      address: party.address,
    });
  }
  await refreshEvidenceRecordStatus(admin, record.id);
  return { sourceId, recordId: record.id };
}

export async function storeApprovedSnapshot(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string | null;
    messageId: string;
    raw: Buffer;
    approvedAt: string;
  }
): Promise<{ snapshotId: string; recordId: string; sha256: string } | { missing: true } | { error: string }> {
  const record = await ensureEvidenceRecord(admin, {
    caseId: input.caseId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    sourceStatus: "approved_snapshot",
  });
  if ("missing" in record || "error" in record) return record;

  const existing = await admin
    .from("evidence_snapshots")
    .select("id, sha256")
    .eq("message_id", input.messageId)
    .maybeSingle();
  if (existing.error && !isMissingRelation(existing.error)) return { error: existing.error.message };
  if (existing.data?.id) {
    await refreshEvidenceRecordStatus(admin, record.id);
    return {
      snapshotId: existing.data.id as string,
      recordId: record.id,
      sha256: (existing.data as { sha256: string }).sha256,
    };
  }

  const path = `${input.caseId}/${input.messageId}/approved-snapshot.eml`;
  const stored = await storeEvidenceBytes(admin, {
    caseId: input.caseId,
    path,
    bytes: input.raw,
    contentType: "message/rfc822",
  });
  if ("error" in stored) return stored;

  const inserted = await admin
    .from("evidence_snapshots")
    .insert({
      evidence_record_id: record.id,
      case_id: input.caseId,
      message_id: input.messageId,
      storage_path: path,
      sha256: stored.sha256,
      approved_at: input.approvedAt,
    })
    .select("id")
    .single();
  if (inserted.error) return { error: inserted.error.message };
  await refreshEvidenceRecordStatus(admin, record.id);
  return {
    snapshotId: (inserted.data as { id: string }).id,
    recordId: record.id,
    sha256: stored.sha256,
  };
}

export async function loadCapturedOriginal(
  admin: Admin,
  input: { caseId: string; messageId: string }
): Promise<
  | { available: false; sourceStatus: SourceStatus }
  | {
      available: true;
      sourceStatus: "captured_original";
      storagePath: string;
      sha256: string | null;
      provider: string;
      rfcMessageId: string | null;
    }
> {
  const record = await admin
    .from("evidence_records")
    .select("id, source_status")
    .eq("case_id", input.caseId)
    .eq("message_id", input.messageId)
    .maybeSingle();
  const sourceStatus = ((record.data as { source_status?: SourceStatus } | null)?.source_status ??
    "stored_text_only") as SourceStatus;
  if (!record.data?.id) return { available: false, sourceStatus };
  const source = await admin
    .from("evidence_sources")
    .select("storage_path, sha256, provider, rfc_message_id, source_status")
    .eq("evidence_record_id", record.data.id)
    .eq("source_status", "captured_original")
    .order("captured_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = source.data as
    | {
        storage_path?: string | null;
        sha256?: string | null;
        provider?: string;
        rfc_message_id?: string | null;
      }
    | null;
  if (!row?.storage_path) return { available: false, sourceStatus };
  return {
    available: true,
    sourceStatus: "captured_original",
    storagePath: row.storage_path,
    sha256: row.sha256 ?? null,
    provider: row.provider ?? "unknown",
    rfcMessageId: row.rfc_message_id ?? null,
  };
}

export async function loadApprovedSnapshot(
  admin: Admin,
  input: { caseId: string; messageId: string }
): Promise<
  | { available: false }
  | { available: true; storagePath: string; sha256: string; approvedAt: string | null }
> {
  const snapshot = await admin
    .from("evidence_snapshots")
    .select("storage_path, sha256, approved_at")
    .eq("case_id", input.caseId)
    .eq("message_id", input.messageId)
    .maybeSingle();
  const row = snapshot.data as
    | { storage_path?: string | null; sha256?: string | null; approved_at?: string | null }
    | null;
  if (!row?.storage_path || !row.sha256) return { available: false };
  return {
    available: true,
    storagePath: row.storage_path,
    sha256: row.sha256,
    approvedAt: row.approved_at ?? null,
  };
}
