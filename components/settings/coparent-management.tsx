"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import {
  SETTINGS_SUPPORTING,
  FamilyMemberRow,
  SettingsActionButton,
  SettingsField,
  SettingsInput,
  SettingsSelect,
} from "@/components/settings/settings-ui";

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
  communicationPlatform,
  invitationStatus,
}: {
  compact?: boolean;
  communicationPlatform?: string | null;
  invitationStatus?: string | null;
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

  const participation =
    coparent?.participationKind === "registered" ? "Registered MyVow participant" : coparent ? "External co-parent" : "Not configured";
  const invitation =
    invitationStatus === "invited"
      ? "Invitation sent"
      : invitationStatus === "connected"
        ? "Connected in MyVow"
        : invitationStatus === "external"
          ? "No MyVow invitation"
          : null;

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <FamilyMemberRow
        name={coparent?.displayName || "Not configured"}
        description={[participation, invitation, communicationPlatform].filter(Boolean).join(" · ")}
        onAction={() => setOpen(true)}
      />

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="w-full max-w-md rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Manage Co-parent</h2>
            <p className={SETTINGS_SUPPORTING}>
              Saving contact information does not send an invitation, create login credentials, or grant access to family records.
            </p>
            <IdentityFields form={form} onChange={setForm} />
            {coparent && canReplace ? (
              <button
                type="button"
                className="text-sm text-[#A85C5C] hover:underline"
                onClick={() => {
                  setOpen(false);
                  void openReplace();
                }}
              >
                Replace Co-parent
              </button>
            ) : null}
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setOpen(false)}>Cancel</SettingsActionButton>
              <SettingsActionButton type="button" variant="primary" disabled={saving} onClick={() => void saveManage()}>
                {saving ? "Saving…" : "Save"}
              </SettingsActionButton>
            </div>
          </div>
        </div>
      ) : null}

      {replaceOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setReplaceOpen(false); }}>
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Replace Co-parent</h2>
            <p className={SETTINGS_SUPPORTING}>
              Replacing {coparent?.displayName || "the current co-parent"} revokes that account&apos;s access to this family.
              Historical communications stay attributed to the original sender. Children, calendars, schedules, documents, expenses, Gmail, and Civil Communicator settings stay in place.
              Only records you mark below are excluded from official reports. This does not send an invitation.
            </p>
            <IdentityFields form={replaceForm} onChange={setReplaceForm} hideParticipation />
            <div className="space-y-2">
              <p className="text-sm font-medium text-[#2D3436]">Mark confirmed test communications</p>
              <p className={SETTINGS_SUPPORTING}>Leave a record unchecked to keep it in official reports.</p>
              <div className="max-h-40 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {messages.length === 0 ? <p className={SETTINGS_SUPPORTING}>No communications loaded.</p> : null}
                {messages.map((row) => (
                  <label key={row.id} className="flex items-start gap-2 text-sm text-[#2D3436]">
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
              <p className="text-sm font-medium text-[#2D3436]">Mark confirmed test documents</p>
              <div className="max-h-32 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {documents.length === 0 ? <p className={SETTINGS_SUPPORTING}>No documents loaded.</p> : null}
                {documents.map((row) => (
                  <label key={row.id} className="flex items-start gap-2 text-sm text-[#2D3436]">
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
            <label className="flex items-start gap-2 text-sm text-[#2D3436]">
              <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} />
              <span>I understand the current co-parent will lose access, historical records will stay attributed to the original sender, and no invitation will be sent.</span>
            </label>
            {replaceError ? <p className="text-sm text-[#C3442D]">{replaceError}</p> : null}
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setReplaceOpen(false)}>Cancel</SettingsActionButton>
              <SettingsActionButton type="button" variant="danger" disabled={saving} onClick={() => void saveReplace()}>
                {saving ? "Replacing…" : "Replace Co-parent"}
              </SettingsActionButton>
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
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <SettingsField label="First name">
          <SettingsInput value={form.firstName} onChange={(e) => onChange({ ...form, firstName: e.target.value })} />
        </SettingsField>
        <SettingsField label="Last name">
          <SettingsInput value={form.lastName} onChange={(e) => onChange({ ...form, lastName: e.target.value })} />
        </SettingsField>
      </div>
      <SettingsField label="Display name">
        <SettingsInput value={form.displayName} onChange={(e) => onChange({ ...form, displayName: e.target.value })} />
      </SettingsField>
      <SettingsField label="External communication email" description="Optional when Civil Communicator is the exclusive platform.">
        <SettingsInput type="email" value={form.externalEmail} onChange={(e) => onChange({ ...form, externalEmail: e.target.value })} />
      </SettingsField>
      <SettingsField label="Civil Communicator author name" description="Use this when Civil Communicator shows a different author name.">
        <SettingsInput value={form.civilCommunicatorAuthorName} onChange={(e) => onChange({ ...form, civilCommunicatorAuthorName: e.target.value })} />
      </SettingsField>
      {hideParticipation ? null : (
        <SettingsField
          label="Participation status"
          description="An external co-parent does not need a MyVow account. Inviting a co-parent remains a separate action."
        >
          <SettingsSelect
            className="max-w-none"
            value={form.participationKind}
            onChange={(e) => onChange({ ...form, participationKind: e.target.value === "registered" ? "registered" : "external" })}
          >
            <option value="external">External co-parent</option>
            <option value="registered">Registered MyVow participant</option>
          </SettingsSelect>
        </SettingsField>
      )}
    </div>
  );
}
