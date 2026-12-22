"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";

function notifyCoparentIdentityChanged() {
  window.dispatchEvent(new Event("myvow:coparent-identity-changed"));
}

type CoparentIdentity = {
  id: string | null;
  firstName: string;
  lastName: string;
  displayName: string;
  externalEmail: string | null;
  civilCommunicatorAuthorName: string | null;
  participationKind: "external" | "registered";
  membershipStatus: "active" | "replaced";
};

type RecordChoice = {
  id: string;
  createdAt: string;
  snippet?: string;
  title?: string;
  excluded: boolean;
  restorable?: boolean;
};

const emptyForm = {
  firstName: "",
  lastName: "",
  displayName: "",
  externalEmail: "",
  civilCommunicatorAuthorName: "",
  participationKind: "external" as "external" | "registered",
};

export function CoparentManagement({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [coparent, setCoparent] = useState<CoparentIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [replaceForm, setReplaceForm] = useState(emptyForm);
  const [messages, setMessages] = useState<RecordChoice[]>([]);
  const [documents, setDocuments] = useState<RecordChoice[]>([]);
  const [testMessageIds, setTestMessageIds] = useState<string[]>([]);
  const [testDocumentIds, setTestDocumentIds] = useState<string[]>([]);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreMessageIds, setRestoreMessageIds] = useState<string[]>([]);
  const [restoreDocumentIds, setRestoreDocumentIds] = useState<string[]>([]);
  const [correctionReason, setCorrectionReason] = useState("");
  const [canReplace, setCanReplace] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const router = useRouter();

  const load = useCallback(async () => {
    const res = await fetch("/api/cases/coparent");
    const data = (await res.json().catch(() => ({}))) as {
      coparent?: CoparentIdentity | null;
      canReplace?: boolean;
    };
    if (!res.ok) return;
    setCoparent(data.coparent ?? null);
    setCanReplace(data.canReplace === true);
    if (data.coparent) {
      setForm({
        firstName: data.coparent.firstName,
        lastName: data.coparent.lastName,
        displayName: data.coparent.displayName,
        externalEmail: data.coparent.externalEmail ?? "",
        civilCommunicatorAuthorName: data.coparent.civilCommunicatorAuthorName ?? "",
        participationKind: data.coparent.participationKind,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveManage() {
    setSaving(true);
    try {
      const res = await fetch("/api/cases/coparent", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        showErrorToast(data.error ?? "The co-parent could not be saved.");
        return;
      }
      showSuccessToast("Co-parent information saved. No invitation was sent.");
      setOpen(false);
      await load();
      notifyCoparentIdentityChanged();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function openReplace() {
    setReplaceOpen(true);
    setReplaceError(null);
    setConfirmReplace(false);
    setTestMessageIds([]);
    setTestDocumentIds([]);
    const res = await fetch("/api/cases/coparent/records");
    const data = (await res.json().catch(() => ({}))) as {
      messages?: RecordChoice[];
      documents?: RecordChoice[];
    };
    setMessages(data.messages ?? []);
    setDocuments(data.documents ?? []);
  }

  async function openRestore() {
    setRestoreOpen(true);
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
      setRestoreOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function saveReplace() {
    if (!confirmReplace) {
      const message = "Confirm the replacement before continuing.";
      setReplaceError(message);
      showErrorToast(message);
      return;
    }
    setSaving(true);
    setReplaceError(null);
    try {
      const res = await fetch("/api/cases/coparent/replace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...replaceForm,
          confirm: true,
          expectedCurrentMemberId: coparent?.id ?? null,
          testMessageIds,
          testDocumentIds,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        coparent?: CoparentIdentity | null;
      };
      if (!res.ok) {
        const message = data.error ?? "The co-parent could not be replaced.";
        setReplaceError(message);
        showErrorToast(message);
        return;
      }
      if (data.coparent) setCoparent(data.coparent);
      showSuccessToast("Co-parent replaced. Historical records were preserved.");
      setReplaceOpen(false);
      await load();
      notifyCoparentIdentityChanged();
      router.refresh();
    } catch {
      const message = "The replacement request failed before the server responded. Reload and try again.";
      setReplaceError(message);
      showErrorToast(message);
    } finally {
      setSaving(false);
    }
  }

  function toggle(list: string[], id: string, checked: boolean): string[] {
    return checked ? [...new Set([...list, id])] : list.filter((value) => value !== id);
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-foreground">
          Co-parent: {coparent?.displayName || "Not configured"}
          {coparent?.externalEmail ? ` · ${coparent.externalEmail}` : ""}
          {coparent ? ` · ${coparent.participationKind === "registered" ? "Registered MyVow participant" : "External co-parent"}` : ""}
        </p>
        <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => setOpen(true)}>
          Manage Co-parent
        </Button>
        {coparent && canReplace ? (
          <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void openReplace()}>
            Replace Co-parent
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void openRestore()}>
          Correct report exclusion
        </Button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="w-full max-w-md rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-lg font-semibold text-foreground">Manage Co-parent</h2>
            <p className="text-xs text-foreground-secondary">
              Saving contact information does not send an invitation, create login credentials, or grant access to family records.
            </p>
            <IdentityFields form={form} onChange={setForm} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full h-8 text-xs" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="button" size="sm" className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white" disabled={saving} onClick={() => void saveManage()}>
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {replaceOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setReplaceOpen(false); }}>
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-lg font-semibold text-foreground">Replace Co-parent</h2>
            <p className="text-xs text-foreground-secondary">
              Replacing {coparent?.displayName || "the current co-parent"} revokes that account&apos;s access to this family.
              Historical communications stay attributed to the original sender. Children, calendars, schedules, documents, expenses, Gmail, and Civil Communicator settings stay in place.
              Only records you mark below are excluded from official reports. This does not send an invitation.
            </p>
            <IdentityFields form={replaceForm} onChange={setReplaceForm} hideParticipation />
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground">Mark confirmed test communications</p>
              <p className="text-xs text-foreground-secondary">Leave a record unchecked to keep it in official reports.</p>
              <div className="max-h-40 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {messages.length === 0 ? <p className="text-xs text-foreground-secondary">No communications loaded.</p> : null}
                {messages.map((row) => (
                  <label key={row.id} className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      disabled={row.excluded}
                      checked={row.excluded || testMessageIds.includes(row.id)}
                      onChange={(e) => setTestMessageIds((current) => toggle(current, row.id, e.target.checked))}
                    />
                    <span>{row.excluded ? "Already excluded. " : ""}{row.snippet || "Stored communication"}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground">Mark confirmed test documents</p>
              <div className="max-h-32 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {documents.length === 0 ? <p className="text-xs text-foreground-secondary">No documents loaded.</p> : null}
                {documents.map((row) => (
                  <label key={row.id} className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      disabled={row.excluded}
                      checked={row.excluded || testDocumentIds.includes(row.id)}
                      onChange={(e) => setTestDocumentIds((current) => toggle(current, row.id, e.target.checked))}
                    />
                    <span>{row.excluded ? "Already excluded. " : ""}{row.title}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} />
              <span>I understand the current co-parent will lose access, historical records will stay attributed to the original sender, and no invitation will be sent.</span>
            </label>
            {replaceError ? <p className="text-xs text-destructive">{replaceError}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full h-8 text-xs" onClick={() => setReplaceOpen(false)}>Cancel</Button>
              <Button type="button" size="sm" className="rounded-full h-8 text-xs bg-[#D0705A] hover:bg-[#B85E4A] text-white" disabled={saving} onClick={() => void saveReplace()}>
                {saving ? "Replacing…" : "Replace Co-parent"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {restoreOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setRestoreOpen(false); }}>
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
                    onChange={(e) => setRestoreMessageIds((current) => toggle(current, row.id, e.target.checked))}
                  />
                  <span>{row.snippet || "Stored communication"}</span>
                </label>
              ))}
              {documents.filter((row) => row.restorable).map((row) => (
                <label key={row.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={restoreDocumentIds.includes(row.id)}
                    onChange={(e) => setRestoreDocumentIds((current) => toggle(current, row.id, e.target.checked))}
                  />
                  <span>{row.title}</span>
                </label>
              ))}
            </div>
            <div>
              <Label className="text-xs">Correction reason</Label>
              <Input className="mt-1 h-9" value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full h-8 text-xs" onClick={() => setRestoreOpen(false)}>Cancel</Button>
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

function IdentityFields({
  form,
  onChange,
  hideParticipation = false,
}: {
  form: typeof emptyForm;
  onChange: (next: typeof emptyForm) => void;
  hideParticipation?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs">First name</Label>
          <Input className="mt-1 h-9" value={form.firstName} onChange={(e) => onChange({ ...form, firstName: e.target.value })} />
        </div>
        <div>
          <Label className="text-xs">Last name</Label>
          <Input className="mt-1 h-9" value={form.lastName} onChange={(e) => onChange({ ...form, lastName: e.target.value })} />
        </div>
      </div>
      <div>
        <Label className="text-xs">Display name</Label>
        <Input className="mt-1 h-9" value={form.displayName} onChange={(e) => onChange({ ...form, displayName: e.target.value })} />
      </div>
      <div>
        <Label className="text-xs">External communication email</Label>
        <Input className="mt-1 h-9" type="email" value={form.externalEmail} onChange={(e) => onChange({ ...form, externalEmail: e.target.value })} />
        <p className="mt-1 text-xs text-foreground-secondary">Optional when Civil Communicator is the exclusive platform.</p>
      </div>
      <div>
        <Label className="text-xs">Civil Communicator author name</Label>
        <Input className="mt-1 h-9" value={form.civilCommunicatorAuthorName} onChange={(e) => onChange({ ...form, civilCommunicatorAuthorName: e.target.value })} />
        <p className="mt-1 text-xs text-foreground-secondary">Use this when Civil Communicator shows a different author name.</p>
      </div>
      {hideParticipation ? null : (
        <div>
          <Label className="text-xs">Participation status</Label>
          <select
            className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={form.participationKind}
            onChange={(e) => onChange({ ...form, participationKind: e.target.value === "registered" ? "registered" : "external" })}
          >
            <option value="external">External co-parent</option>
            <option value="registered">Registered MyVow participant</option>
          </select>
          <p className="mt-1 text-xs text-foreground-secondary">
            An external co-parent does not need a MyVow account. Inviting a co-parent remains a separate action.
          </p>
        </div>
      )}
    </div>
  );
}
