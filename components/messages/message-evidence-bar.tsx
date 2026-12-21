"use client";

import { useEffect, useState } from "react";
import { evidenceActions, sourceEvidenceLabel } from "@/lib/evidence/message-evidence";

type OriginalStatus = {
  available?: boolean;
  sourceStatus?: string | null;
  provider?: string | null;
  rfcMessageId?: string | null;
  sha256?: string | null;
};

type SnapshotStatus = {
  available?: boolean;
  sha256?: string | null;
  approvedAt?: string | null;
};

type AttachmentItem = {
  kind: "original" | "document";
  label: string;
  href: string;
};

type Props = {
  messageId: string;
  direction: "incoming" | "outgoing";
};

export function MessageEvidenceBar({ messageId, direction }: Props) {
  const [loading, setLoading] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [original, setOriginal] = useState<OriginalStatus | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotStatus | null>(null);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [originalRes, snapshotRes, attachmentRes] = await Promise.all([
          fetch(`/api/evidence/messages/${encodeURIComponent(messageId)}/original-email`),
          fetch(`/api/evidence/messages/${encodeURIComponent(messageId)}/approved-snapshot`),
          fetch(`/api/evidence/messages/${encodeURIComponent(messageId)}/attachments`),
        ]);
        const originalBody = (await originalRes.json().catch(() => ({}))) as OriginalStatus;
        const snapshotBody = (await snapshotRes.json().catch(() => ({}))) as SnapshotStatus;
        const attachmentBody = (await attachmentRes.json().catch(() => ({}))) as {
          attachments?: AttachmentItem[];
        };
        if (cancelled) return;
        setOriginal(originalRes.ok ? originalBody : { available: false });
        setSnapshot(snapshotRes.ok ? snapshotBody : { available: false });
        setAttachments(attachmentRes.ok ? attachmentBody.attachments ?? [] : []);
      } catch {
        if (!cancelled) {
          setOriginal({ available: false });
          setSnapshot({ available: false });
          setAttachments([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  const actions = evidenceActions({
    direction,
    originalAvailable: original?.available === true,
    snapshotAvailable: snapshot?.available === true,
    attachmentCount: attachments.length,
  });

  return (
    <div className="mt-2 border-t border-[#E8E4DC] pt-2 not-italic" data-testid="message-evidence-bar">
      {loading ? (
        <p className="text-[11px] text-[#8A8A8A]">Checking stored evidence…</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-left text-[11px]">
          {actions.original.enabled ? (
            <a
              href={`/api/evidence/messages/${encodeURIComponent(messageId)}/original-email?download=1`}
              className="text-[#5B7A52] hover:underline"
            >
              {actions.original.label}
            </a>
          ) : (
            <span className="text-[#8A8A8A]">{actions.original.label}</span>
          )}
          {actions.attachments ? (
            attachments.length === 1 ? (
              <a href={attachments[0].href} className="text-[#5B7A52] hover:underline">
                Download Attachments
              </a>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[#8A8A8A]">Download Attachments</span>
                {attachments.map((file) => (
                  <a key={`${file.kind}-${file.href}`} href={file.href} className="text-[#5B7A52] hover:underline">
                    {file.label}
                  </a>
                ))}
              </span>
            )
          ) : null}
          <button
            type="button"
            className="text-[#5B7A52] hover:underline"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? "Hide message details" : "Message Details"}
          </button>
          {actions.snapshot ? (
            actions.snapshot.enabled ? (
              <a
                href={`/api/evidence/messages/${encodeURIComponent(messageId)}/approved-snapshot?download=1`}
                className="text-[#5B7A52] hover:underline"
              >
                {actions.snapshot.label}
              </a>
            ) : (
              <span className="text-[#8A8A8A]">{actions.snapshot.label}</span>
            )
          ) : null}
        </div>
      )}
      {detailsOpen ? (
        <dl className="mt-2 space-y-1 text-left text-[11px] text-[#3D3D3D]" data-testid="message-evidence-details">
          <div>
            <dt className="inline text-[#8A8A8A]">Stored message text: </dt>
            <dd className="inline">The wording saved in Messages. This is not the original email file.</dd>
          </div>
          <div>
            <dt className="inline text-[#8A8A8A]">Original email: </dt>
            <dd className="inline">{sourceEvidenceLabel(original?.available ? "captured_original" : original?.sourceStatus)}</dd>
          </div>
          {original?.available && original.sha256 ? (
            <div>
              <dt className="inline text-[#8A8A8A]">Original SHA-256: </dt>
              <dd className="inline break-all font-mono">{original.sha256}</dd>
            </div>
          ) : null}
          {original?.rfcMessageId ? (
            <div>
              <dt className="inline text-[#8A8A8A]">Message-ID: </dt>
              <dd className="inline break-all">{original.rfcMessageId}</dd>
            </div>
          ) : null}
          {direction === "outgoing" ? (
            <div>
              <dt className="inline text-[#8A8A8A]">Approved snapshot: </dt>
              <dd className="inline">
                {snapshot?.available
                  ? "The wording approved before transmission. This is separate from the transmitted original."
                  : "Approved snapshot unavailable."}
              </dd>
            </div>
          ) : null}
          {snapshot?.available && snapshot.sha256 ? (
            <div>
              <dt className="inline text-[#8A8A8A]">Snapshot SHA-256: </dt>
              <dd className="inline break-all font-mono">{snapshot.sha256}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </div>
  );
}
