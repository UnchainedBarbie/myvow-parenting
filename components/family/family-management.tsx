"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, UserRound, Users } from "lucide-react";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import { CoparentManagement } from "@/components/settings/coparent-management";
import { useOptionalSettingsSave, useSettingsSaveSection } from "@/components/settings/settings-save";
import { sameSettingsValue } from "@/lib/settings/save-session";
import {
  SETTINGS_MAX_WIDTH,
  SETTINGS_SUPPORTING,
  SettingsInfo,
  FamilyMemberRow,
  SettingsActionButton,
  SettingsInput,
  SettingsSelect,
  SettingsSubsection,
  SettingsSubsectionStack,
} from "@/components/settings/settings-ui";
import {
  GRADE_OPTIONS,
  childAccessLabel,
  communicationPlatformLabel,
  familyInitials,
  formatChildAge,
  gradeLabel,
  type FamilyChild,
} from "@/lib/family/presentation";

type FamilyCoparent = {
  status: "not_invited" | "invited" | "connected" | "external";
};

function Avatar({ name, image }: { name: string; image?: string | null }) {
  if (image) {
    return <img src={image} alt="" className="h-10 w-10 rounded-full object-cover border border-[#E8E4DC]" />;
  }
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EEF2E9] text-sm font-medium text-[#5B7A52]">
      {familyInitials(name)}
    </div>
  );
}

export function FamilyManagement() {
  const router = useRouter();
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [children, setChildren] = useState<FamilyChild[]>([]);
  const [family, setFamily] = useState<FamilyCoparent | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedChild, setSelectedChild] = useState<FamilyChild | null>(null);
  const [showAddChild, setShowAddChild] = useState(false);
  const [addFirstName, setAddFirstName] = useState("");
  const [addDob, setAddDob] = useState("");
  const [addGrade, setAddGrade] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addSaving, setAddSaving] = useState(false);
  const [editFirstName, setEditFirstName] = useState("");
  const [editDob, setEditDob] = useState("");
  const [editGrade, setEditGrade] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSaving, setPinSaving] = useState(false);
  const [pinSaved, setPinSaved] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSending, setInviteSending] = useState(false);
  const [inviteSent, setInviteSent] = useState<string | null>(null);
  const [editSageTone, setEditSageTone] = useState("default");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FamilyChild | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [familyCode, setFamilyCode] = useState<string | null>(null);
  const [codeVisible, setCodeVisible] = useState(false);
  const [codeLoading, setCodeLoading] = useState(true);
  const [codeRotating, setCodeRotating] = useState(false);
  const [kidsLabelUser, setKidsLabelUser] = useState("Mom");
  const [kidsLabelCoparent, setKidsLabelCoparent] = useState("Dad");
  const [savedKidsLabelUser, setSavedKidsLabelUser] = useState("Mom");
  const [savedKidsLabelCoparent, setSavedKidsLabelCoparent] = useState("Dad");
  const [kidsLabelsSaving, setKidsLabelsSaving] = useState(false);
  const settingsSave = useOptionalSettingsSave();

  const load = useCallback(async () => {
    try {
      const [childrenRes, coparentRes, channelRes] = await Promise.all([
        fetch("/api/children"),
        fetch("/api/cases/coparent"),
        fetch("/api/communication-channels"),
      ]);
      const childrenBody = (await childrenRes.json().catch(() => ({}))) as { children?: FamilyChild[]; error?: string };
      if (!childrenRes.ok) {
        setLoadError(childrenBody.error ?? "Family members could not be loaded.");
        return;
      }
      setChildren(childrenBody.children ?? []);
      if (coparentRes.ok) {
        const coparentBody = (await coparentRes.json().catch(() => ({}))) as { family?: FamilyCoparent | null };
        setFamily(coparentBody.family ?? null);
      }
      if (channelRes.ok) {
        const channelBody = (await channelRes.json().catch(() => ({}))) as { communicationPlatform?: string | null };
        setPlatform(channelBody.communicationPlatform ?? null);
      }
      setLoadError(null);
    } catch {
      setLoadError("Family members could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    function onIdentityChanged() {
      void load();
    }
    window.addEventListener("myvow:coparent-identity-changed", onIdentityChanged);
    return () => window.removeEventListener("myvow:coparent-identity-changed", onIdentityChanged);
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    setCodeLoading(true);
    fetch("/api/family/code")
      .then((res) => res.json().catch(() => ({})))
      .then((data: { family_code?: string | null }) => {
        if (!cancelled) setFamilyCode(data.family_code ?? null);
      })
      .finally(() => {
        if (!cancelled) setCodeLoading(false);
      });
    fetch("/api/case-details")
      .then((res) => res.json().catch(() => ({})))
      .then((data: { kids_label_user?: string | null; kids_label_coparent?: string | null }) => {
        if (cancelled) return;
        if (data.kids_label_user) {
          setKidsLabelUser(data.kids_label_user);
          setSavedKidsLabelUser(data.kids_label_user);
        }
        if (data.kids_label_coparent) {
          setKidsLabelCoparent(data.kids_label_coparent);
          setSavedKidsLabelCoparent(data.kids_label_coparent);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openChild(child: FamilyChild) {
    setSelectedChild(child);
    setEditFirstName(child.first_name);
    setEditDob(child.date_of_birth ? String(child.date_of_birth).slice(0, 10) : "");
    setEditGrade(child.grade_level ?? "");
    setEditSageTone(child.kid_sage_tone ?? "default");
    setEditError(null);
    setPin("");
    setPinError(null);
    setPinSaved(false);
    setInviteEmail(child.invited_email ?? "");
    setInvitePhone(child.invited_phone ?? "");
    setInviteError(null);
    setInviteSent(null);
  }

  async function refreshSelected(childId: string) {
    const res = await fetch("/api/children");
    const body = (await res.json().catch(() => ({}))) as { children?: FamilyChild[] };
    const next = body.children ?? [];
    setChildren(next);
    const updated = next.find((child) => child.id === childId) ?? null;
    setSelectedChild(updated);
    router.refresh();
  }

  async function saveChild(event: FormEvent) {
    event.preventDefault();
    if (!selectedChild) return;
    const first = editFirstName.trim();
    if (!first) {
      setEditError("First name is required");
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/children/${selectedChild.id}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: first,
          date_of_birth: editDob || null,
          grade_level: editGrade || null,
          kid_sage_tone: editSageTone === "younger" || editSageTone === "older" ? editSageTone : "default",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError((data as { error?: string }).error ?? "Failed to update");
        return;
      }
      await refreshSelected(selectedChild.id);
    } finally {
      setEditSaving(false);
    }
  }

  async function addChild(event: FormEvent) {
    event.preventDefault();
    const first = addFirstName.trim();
    if (!first) {
      setAddError("First name is required");
      return;
    }
    setAddSaving(true);
    setAddError(null);
    try {
      const res = await fetch("/api/children/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: first,
          date_of_birth: addDob || null,
          grade_level: addGrade || null,
          minor_no_account: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAddError((data as { error?: string }).error ?? "Failed to add child");
        return;
      }
      setShowAddChild(false);
      setAddFirstName("");
      setAddDob("");
      setAddGrade("");
      await load();
      router.refresh();
    } finally {
      setAddSaving(false);
    }
  }

  async function savePin(event: FormEvent) {
    event.preventDefault();
    if (!selectedChild) return;
    const nextPin = pin.replace(/\D/g, "");
    if (nextPin.length < 4 || nextPin.length > 6) {
      setPinError("Enter a 4–6 digit PIN");
      return;
    }
    setPinSaving(true);
    setPinError(null);
    try {
      const res = await fetch("/api/kids/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: selectedChild.id, pin: nextPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPinError((data as { message?: string }).message ?? "Failed to set PIN");
        return;
      }
      showSuccessToast("PIN saved.");
      setPin("");
      setPinSaved(true);
      await refreshSelected(selectedChild.id);
    } finally {
      setPinSaving(false);
    }
  }

  async function sendInvite(event: FormEvent) {
    event.preventDefault();
    if (!selectedChild) return;
    const email = inviteEmail.trim().toLowerCase();
    const phone = invitePhone.trim();
    if (!email && !phone) {
      setInviteError("Enter an email address or phone number");
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setInviteError("Enter a valid email address");
      return;
    }
    setInviteSending(true);
    setInviteError(null);
    try {
      if (email) {
        const res = await fetch("/api/kids-invites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            child_id: selectedChild.id,
            email,
            kids_label_user: kidsLabelUser,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setInviteError((data as { message?: string }).message ?? "Failed to send invite");
          return;
        }
        setInviteSent(email);
      }
      const updateRes = await fetch(`/api/children/${selectedChild.id}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          member_status: "invited",
          invited_email: email || selectedChild.invited_email || null,
          invited_phone: phone || null,
        }),
      });
      const updateData = await updateRes.json().catch(() => ({}));
      if (!updateRes.ok) {
        setInviteError((updateData as { error?: string }).error ?? "Failed to save invitation details");
        return;
      }
      if (!email) setInviteSent(phone);
      await refreshSelected(selectedChild.id);
    } finally {
      setInviteSending(false);
    }
  }

  async function markMinorNoAccount() {
    if (!selectedChild) return;
    const res = await fetch(`/api/children/${selectedChild.id}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ member_status: "active" }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showErrorToast((data as { error?: string }).error ?? "Failed to update");
      return;
    }
    await refreshSelected(selectedChild.id);
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selectedChild) return;
    setAvatarUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/children/${selectedChild.id}/avatar`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast((data as { error?: string }).error ?? "Failed to upload photo.");
        return;
      }
      await refreshSelected(selectedChild.id);
    } finally {
      setAvatarUploading(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/children/${deleteTarget.id}/delete`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showErrorToast((data as { error?: string }).error ?? "Failed to remove child");
        return;
      }
      setDeleteTarget(null);
      setSelectedChild(null);
      await load();
      router.refresh();
    } finally {
      setDeleting(false);
    }
  }

  async function rotateCode() {
    setCodeRotating(true);
    try {
      const res = await fetch("/api/family/code", { method: "PATCH" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof (data as { family_code?: string }).family_code === "string") {
        setFamilyCode((data as { family_code: string }).family_code);
        setCodeVisible(true);
      } else {
        showErrorToast((data as { message?: string }).message ?? "Failed to rotate code");
      }
    } finally {
      setCodeRotating(false);
    }
  }

  async function saveKidsLabels() {
    setKidsLabelsSaving(true);
    try {
      const res = await fetch("/api/case-details", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kids_label_user: kidsLabelUser.trim() || null,
          kids_label_coparent: kidsLabelCoparent.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = (data as { error?: string }).error ?? "Failed to save";
        if (settingsSave) throw new Error(message);
        showErrorToast(message);
        return;
      }
      const confirmed = (await fetch("/api/case-details").then((response) => response.json().catch(() => ({})))) as {
        kids_label_user?: string | null;
        kids_label_coparent?: string | null;
      };
      const expectedUser = kidsLabelUser.trim() || null;
      const expectedCoparent = kidsLabelCoparent.trim() || null;
      if ((confirmed.kids_label_user ?? null) !== expectedUser || (confirmed.kids_label_coparent ?? null) !== expectedCoparent) {
        throw new Error("Kids labels could not be confirmed.");
      }
      const nextUser = confirmed.kids_label_user ?? kidsLabelUser;
      const nextCoparent = confirmed.kids_label_coparent ?? kidsLabelCoparent;
      setKidsLabelUser(nextUser);
      setKidsLabelCoparent(nextCoparent);
      setSavedKidsLabelUser(nextUser);
      setSavedKidsLabelCoparent(nextCoparent);
    } catch (error) {
      if (settingsSave) throw error;
      showErrorToast(error instanceof Error ? error.message : "Failed to save");
    } finally {
      setKidsLabelsSaving(false);
    }
  }

  useSettingsSaveSection({
    id: "family-kids-labels",
    dirty: !sameSettingsValue(
      { user: kidsLabelUser, coparent: kidsLabelCoparent },
      { user: savedKidsLabelUser, coparent: savedKidsLabelCoparent }
    ),
    valid: true,
    save: saveKidsLabels,
    discard: () => {
      setKidsLabelUser(savedKidsLabelUser);
      setKidsLabelCoparent(savedKidsLabelCoparent);
    },
  });

  return (
    <div className={`${SETTINGS_MAX_WIDTH} space-y-6`}>
      <input
        ref={avatarFileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => void uploadAvatar(event)}
      />

      {loadError ? <p className="text-sm text-[#C3442D]">{loadError}</p> : null}

      <SettingsSubsectionStack>
      <SettingsSubsection icon={Users} title="Co-parent">
        <CoparentManagement
          communicationPlatform={communicationPlatformLabel(platform)}
          invitationStatus={family?.status ?? null}
        />
      </SettingsSubsection>

        <SettingsSubsection
          icon={UserRound}
          title="Children"
          action={
            <SettingsActionButton type="button" variant="primary" onClick={() => setShowAddChild(true)}>
              Add Child
            </SettingsActionButton>
          }
        >
          {children.length === 0 ? (
            <p className={SETTINGS_SUPPORTING}>No children added yet.</p>
          ) : (
            <ul className="divide-y divide-[#E8E4DC]">
              {children.map((child) => {
                const grade = gradeLabel(child.grade_level);
                return (
                  <li key={child.id}>
                    <FamilyMemberRow
                      name={child.first_name}
                      image={child.profile_image}
                      description={[formatChildAge(child.date_of_birth), grade, childAccessLabel(child)].filter(Boolean).join(" · ")}
                      onAction={() => openChild(child)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsSubsection>

        <SettingsSubsection icon={KeyRound} title="Family access">
          {codeLoading ? (
            <p className={SETTINGS_SUPPORTING}>Loading…</p>
          ) : familyCode ? (
            <div className="space-y-2.5">
              <p className={SETTINGS_SUPPORTING}>
                Children sign in at /kids-login with this code, their name, and a PIN, or they can use an email invitation.
              </p>
              {codeVisible ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium tracking-wide text-[#2D3436]">{familyCode}</span>
                  <SettingsActionButton
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(familyCode);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Copy
                  </SettingsActionButton>
                  <SettingsActionButton type="button" onClick={() => setCodeVisible(false)}>
                    Hide code
                  </SettingsActionButton>
                </div>
              ) : (
                <SettingsActionButton type="button" onClick={() => setCodeVisible(true)}>
                  Show code
                </SettingsActionButton>
              )}
              <button
                type="button"
                className="text-sm font-medium text-[#5B7A52] hover:underline"
                disabled={codeRotating}
                onClick={() => void rotateCode()}
              >
                {codeRotating ? "Rotating…" : "Rotate code"}
              </button>
            </div>
          ) : (
            <p className={SETTINGS_SUPPORTING}>No family code available yet.</p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className={SETTINGS_SUPPORTING}>Kids call you</span>
            <SettingsInput className="h-8 w-24" value={kidsLabelUser} onChange={(event) => setKidsLabelUser(event.target.value)} />
            <span className={SETTINGS_SUPPORTING}>and the other parent</span>
            <SettingsInput className="h-8 w-24" value={kidsLabelCoparent} onChange={(event) => setKidsLabelCoparent(event.target.value)} />
            {settingsSave ? null : (
              <SettingsActionButton type="button" onClick={() => void saveKidsLabels()} disabled={kidsLabelsSaving}>
                {kidsLabelsSaving ? "Saving…" : "Save"}
              </SettingsActionButton>
            )}
          </div>
        </SettingsSubsection>
      </SettingsSubsectionStack>

      {showAddChild ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setShowAddChild(false); }}>
          <form onSubmit={(event) => void addChild(event)} className="w-full max-w-md space-y-3 rounded-card border border-border bg-background p-4 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Add Child</h2>
            <div>
              <span className="text-sm font-medium text-[#2D3436]">First name</span>
              <SettingsInput  value={addFirstName} onChange={(event) => setAddFirstName(event.target.value)} required />
            </div>
            <div>
              <span className="text-sm font-medium text-[#2D3436]">Birthday</span>
              <SettingsInput type="date"  value={addDob} onChange={(event) => setAddDob(event.target.value)} />
            </div>
            <div>
              <span className="text-sm font-medium text-[#2D3436]">Grade</span>
              <SettingsSelect className="max-w-none" value={addGrade} onChange={(event) => setAddGrade(event.target.value)}>
                {GRADE_OPTIONS.map((option) => (
                  <option key={option.value || "empty"} value={option.value}>{option.label}</option>
                ))}
              </SettingsSelect>
            </div>
            {addError ? <p className="text-sm text-[#C3442D]">{addError}</p> : null}
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setShowAddChild(false)}>Cancel</SettingsActionButton>
              <SettingsActionButton type="submit" variant="primary" disabled={addSaving}>{addSaving ? "Saving…" : "Save"}</SettingsActionButton>
            </div>
          </form>
        </div>
      ) : null}

      {selectedChild ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setSelectedChild(null); }}>
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-card border border-border bg-background p-4 shadow-card">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => avatarFileRef.current?.click()} disabled={avatarUploading}>
                <Avatar name={selectedChild.first_name} image={selectedChild.profile_image} />
              </button>
              <div>
                <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">{selectedChild.first_name}</h2>
                <p className={SETTINGS_SUPPORTING}>{avatarUploading ? "Uploading photo…" : "Select the photo to change the avatar."}</p>
              </div>
            </div>

            <form onSubmit={(event) => void saveChild(event)} className="space-y-3">
              <p className="text-sm font-medium text-[#2D3436]">Personal information</p>
              <div>
                <span className="text-sm font-medium text-[#2D3436]">First name</span>
                <SettingsInput  value={editFirstName} onChange={(event) => setEditFirstName(event.target.value)} required />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <span className="text-sm font-medium text-[#2D3436]">Birthday</span>
                  <SettingsInput type="date"  value={editDob} onChange={(event) => setEditDob(event.target.value)} />
                </div>
                <div>
                  <span className="text-sm font-medium text-[#2D3436]">Grade</span>
                  <SettingsSelect className="max-w-none" value={editGrade} onChange={(event) => setEditGrade(event.target.value)}>
                    {GRADE_OPTIONS.map((option) => (
                      <option key={option.value || "empty"} value={option.value}>{option.label}</option>
                    ))}
                  </SettingsSelect>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-[#2D3436]">Sage tone</span>
                  <SettingsInfo about="Sage tone">
                    Controls how Sage communicates with this child: simpler language for younger children, more direct for older ones.
                  </SettingsInfo>
                </div>
                <SettingsSelect
                  value={editSageTone}
                  onChange={(event) => setEditSageTone(event.target.value)}
                >
                  <option value="younger">Younger</option>
                  <option value="default">Default</option>
                  <option value="older">Older</option>
                </SettingsSelect>
              </div>
              {editError ? <p className="text-sm text-[#C3442D]">{editError}</p> : null}
              <SettingsActionButton type="submit" variant="primary" disabled={editSaving}>{editSaving ? "Saving…" : "Save"}</SettingsActionButton>
            </form>

            <div className="space-y-3 border-t border-[#E8E4DC] pt-4">
              <p className="text-sm font-medium text-[#2D3436]">MyVow access</p>
              <p className={SETTINGS_SUPPORTING}>{childAccessLabel(selectedChild)}</p>
              <div className="space-y-2">
                <p className="text-sm font-medium text-[#2D3436]">For young kids</p>
                <span className="text-sm font-medium text-[#2D3436]">{selectedChild.pin_set_at ? "Reset PIN" : "PIN access"}</span>
                {pinSaved ? (
                  <div className="space-y-1">
                    <p className={SETTINGS_SUPPORTING}>
                      {selectedChild.first_name} can sign in at{" "}
                      <span className="font-mono text-[#2D3436]">
                        {typeof window !== "undefined" ? `${window.location.origin}/kids-login` : "/kids-login"}
                      </span>
                      .
                    </p>
                    <p className={SETTINGS_SUPPORTING}>Name: {selectedChild.first_name}</p>
                    <p className={SETTINGS_SUPPORTING}>PIN: the one you just set. They also need the family access code from Family access.</p>
                    <SettingsActionButton type="button" onClick={() => setPinSaved(false)}>
                      {selectedChild.pin_set_at ? "Reset PIN" : "Set PIN"}
                    </SettingsActionButton>
                  </div>
                ) : (
                  <form onSubmit={(event) => void savePin(event)} className="space-y-2">
                    <SettingsInput
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      className="font-mono"
                      placeholder="4–6 digit PIN"
                      value={pin}
                      onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                    {pinError ? <p className="text-sm text-[#C3442D]">{pinError}</p> : null}
                    <SettingsActionButton type="submit" variant="primary" disabled={pinSaving}>
                      {pinSaving ? "Saving…" : selectedChild.pin_set_at ? "Reset PIN" : "Set PIN"}
                    </SettingsActionButton>
                  </form>
                )}
              </div>
              <form onSubmit={(event) => void sendInvite(event)} className="space-y-2">
                <p className="text-sm font-medium text-[#2D3436]">For older kids with email</p>
                <span className="text-sm font-medium text-[#2D3436]">Email invitation</span>
                <SettingsInput type="email"  value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="child@example.com" />
                <span className="text-sm font-medium text-[#2D3436]">Phone (optional)</span>
                <SettingsInput type="tel"  value={invitePhone} onChange={(event) => setInvitePhone(event.target.value)} placeholder="Phone" />
                {inviteError ? <p className="text-sm text-[#C3442D]">{inviteError}</p> : null}
                {inviteSent ? <p className={SETTINGS_SUPPORTING}>Invite sent to {inviteSent}</p> : null}
                <SettingsActionButton type="submit" disabled={inviteSending}>
                  {inviteSending ? "Sending…" : "Send invitation"}
                </SettingsActionButton>
              </form>
              <div>
                <button type="button" className="text-sm text-[#5B7A52] hover:underline" onClick={() => void markMinorNoAccount()}>
                  Minor — no account needed
                </button>
                <p className={SETTINGS_SUPPORTING}>Set status to Active. You manage their information.</p>
              </div>
            </div>

            <div className="flex justify-between gap-2 border-t border-[#E8E4DC] pt-4">
              <SettingsActionButton type="button" onClick={() => setDeleteTarget(selectedChild)}>
                Remove child
              </SettingsActionButton>
              <SettingsActionButton type="button" onClick={() => setSelectedChild(null)}>
                Close
              </SettingsActionButton>
            </div>
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm space-y-3 rounded-card border border-border bg-background p-4 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Remove child?</h2>
            <p className={SETTINGS_SUPPORTING}>
              Remove {deleteTarget.first_name} from your family? This can be undone by contacting support.
            </p>
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setDeleteTarget(null)}>Cancel</SettingsActionButton>
              <SettingsActionButton type="button" variant="primary" disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? "Removing…" : "Remove"}
              </SettingsActionButton>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
