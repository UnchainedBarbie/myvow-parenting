"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";

type RecordChoice = {
  id: string;
  snippet?: string;
  title?: string;
  restorable?: boolean;
};

export function ReportExclusionCorrection() {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [messages, setMessages] = useState<RecordChoice[]>([]);
  const [documents, setDocuments] = useState<RecordChoice[]>([]);
  const [restoreMessageIds, setRestoreMessageIds] = useState<string[]>([]);
  const [restoreDocumentIds, setRestoreDocumentIds] = useState<string[]>([]);
  const [correctionReason, setCorrectionReason] = useState("");

  function toggle(list: string[], id: string, checked: boolean): string[] {
    return checked ? [...new Set([...list, id])] : list.filter((value) => value !== id);
  }

  async function openRestore() {
    setOpen(true);
    setRestoreMessageIds([]);
    setRestoreDocumentIds([]);
    setCorrectionReason("");
    const res = await fetch("/api/cases/coparent/records");
    const data = (await res.json().catch(() => ({}))) as {
      messages?: RecordChoice[];
      documents?: RecordChoice[];
    };
    setMessages(data.messages ?? []);
    setDocuments(data.documents ?? []);
  }

  async function saveRestore() {
    if (!correctionReason.trim()) {
      showErrorToast("Enter a correction reason.");
      return;
    }
    if (restoreMessageIds.length === 0 && restoreDocumentIds.length === 0) {
      showErrorToast("Select the excluded records to restore to official reports.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/cases/coparent/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          correctionReason,
          messageIds: restoreMessageIds,
          documentIds: restoreDocumentIds,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        showErrorToast(data.error ?? "The report exclusion could not be corrected.");
        return;
      }
      showSuccessToast("The selected records were restored to official reports. The original exclusion remains in the history.");
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-card border border-border bg-background p-4 space-y-2">
      <p className="text-sm font-medium text-foreground">Report exclusions</p>
      <p className="text-xs text-foreground-secondary">
        Restore a confirmed test record to official reports. The original communication and evidence stay stored.
      </p>
      <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void openRestore()}>
        Correct report exclusion
      </Button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-lg font-semibold text-foreground">Correct report exclusion</h2>
            <p className="text-xs text-foreground-secondary">
              Restoring a record returns it to official reports. The original exclusion reason, actor, and time stay in the history.
              Communications and evidence are not deleted or rewritten.
            </p>
            <div className="max-h-40 overflow-y-auto rounded-md border border-border p-2 space-y-1">
              {messages.filter((row) => row.restorable).length === 0 && documents.filter((row) => row.restorable).length === 0 ? (
                <p className="text-xs text-foreground-secondary">No confirmed test-record exclusions can be corrected.</p>
              ) : null}
              {messages.filter((row) => row.restorable).map((row) => (
                <label key={row.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={restoreMessageIds.includes(row.id)}
                    onChange={(event) => setRestoreMessageIds((current) => toggle(current, row.id, event.target.checked))}
                  />
                  <span>{row.snippet || "Stored communication"}</span>
                </label>
              ))}
              {documents.filter((row) => row.restorable).map((row) => (
                <label key={row.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={restoreDocumentIds.includes(row.id)}
                    onChange={(event) => setRestoreDocumentIds((current) => toggle(current, row.id, event.target.checked))}
                  />
                  <span>{row.title}</span>
                </label>
              ))}
            </div>
            <div>
              <Label className="text-xs">Correction reason</Label>
              <Input className="mt-1 h-9" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full h-8 text-xs" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white" disabled={saving} onClick={() => void saveRestore()}>
                {saving ? "Restoring…" : "Restore to reports"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
