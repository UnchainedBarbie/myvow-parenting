"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link2, Mail, MessageSquare, Shield, Users, type LucideIcon } from "lucide-react";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import {
  SETTINGS_MAX_WIDTH,
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsEditableRow,
  SettingsInput,
  SettingsRow,
  SettingsStatus,
  SettingsSubsection,
  SettingsTabs,
} from "@/components/settings/settings-ui";
import {
  CHANNEL_TABS,
  activationRequiresConfirmation,
  automaticCheckingLabel,
  civilCommunicatorReadiness,
  formatLocalSyncTime,
  gmailAccountActionLabel,
  gmailConnectionLabel,
  invitationLabel,
  participationLabel,
  platformForTab,
  presentCivilCommunicatorSenders,
  registeredEmailMismatch,
  tabForPlatform,
  tabLabel,
  visibleFieldValue,
  type ChannelTabId,
  type CommunicationPlatform,
} from "@/lib/communication/channel-ui";

type ChannelState = {
  configured: boolean;
  lastSuccessfulSyncAt: string | null;
  lastError: string | null;
  gmailAddress: string | null;
  gmailStatus: string;
  coparentEmails: string[];
  coparentName: string | null;
  civilCommunicatorSenders: { id: string; email: string; standard?: boolean }[];
  civilCommunicatorSetupComplete: boolean;
  communicationPlatform: CommunicationPlatform;
  registeredCommunicationEmail: string | null;
  civilCommunicatorReplyAddress: string | null;
};

type FamilyCoparent = {
  id: string | null;
  name: string;
  email: string | null;
  status: "not_invited" | "invited" | "connected" | "external";
};

type CoparentIdentity = {
  displayName: string;
  participationKind: "external" | "registered";
  userId: string | null;
};

function Field({
  label,
  value,
  action,
}: {
  label: string;
  value: string;
  action?: ReactNode;
}) {
  return <SettingsRow label={label} value={visibleFieldValue(value)} action={action} />;
}

function ChannelOverview({
  icon,
  title,
  active,
  badge,
  description,
}: {
  icon: ReactNode;
  title: string;
  active: boolean;
  badge?: ReactNode;
  description: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-[#5B7A52]">{icon}</span>
        <h3 className="font-heading text-[16px] font-semibold leading-6 text-[#2D3436]">{title}</h3>
        {active ? <SettingsStatus label="Active" /> : null}
        {badge}
      </div>
      <p className={SETTINGS_SUPPORTING}>{description}</p>
    </div>
  );
}

function ChannelSection({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="border-t border-[#E8E4DC] pt-7">
      <SettingsSubsection title={title} description={description} icon={icon}>
        {children}
      </SettingsSubsection>
    </div>
  );
}

export function CommunicationChannels() {
  const [channel, setChannel] = useState<ChannelState | null>(null);
  const [family, setFamily] = useState<FamilyCoparent | null>(null);
  const [identity, setIdentity] = useState<CoparentIdentity | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState<ChannelTabId | null>(null);
  const [senderEmail, setSenderEmail] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingRegistered, setEditingRegistered] = useState(false);
  const editingRegisteredRef = useRef(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [pendingPlatform, setPendingPlatform] = useState<CommunicationPlatform | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const load = useCallback(async () => {
    try {
      const [channelRes, coparentRes] = await Promise.all([
        fetch("/api/communication-channels"),
        fetch("/api/cases/coparent"),
      ]);
      const channelBody = await channelRes.json().catch(() => ({}));
      const coparentBody = await coparentRes.json().catch(() => ({}));
      if (!channelRes.ok) {
        setLoadError(
          (channelBody as { error?: string }).error ??
            "Communication settings could not be loaded. Refresh the page or try again."
        );
        return;
      }
      const next = channelBody as ChannelState;
      setChannel(next);
      if (!editingRegisteredRef.current) {
        setRegisteredEmail(next.registeredCommunicationEmail ?? "");
      }
      setSelectedTab((current) => current ?? tabForPlatform(next.communicationPlatform));
      if (coparentRes.ok) {
        const familyRow = (coparentBody as { family?: FamilyCoparent | null }).family ?? null;
        const identityRow = (coparentBody as { coparent?: CoparentIdentity | null }).coparent ?? null;
        setFamily(familyRow);
        setIdentity(identityRow);
        if (familyRow?.email) setInviteEmail(familyRow.email);
      }
      setLoadError(null);
    } catch {
      setLoadError("Communication settings could not be loaded. Refresh the page or try again.");
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const gmail = params.get("gmail");
    if (gmail === "connected") showSuccessToast("Gmail connected.");
    if (gmail && gmail !== "connected") showErrorToast("Gmail could not be connected.");
    function onIdentityChanged() {
      void load();
    }
    window.addEventListener("myvow:coparent-identity-changed", onIdentityChanged);
    return () => window.removeEventListener("myvow:coparent-identity-changed", onIdentityChanged);
  }, [load]);

  const activePlatform = channel?.communicationPlatform ?? "ordinary_email";
  const activeTab = tabForPlatform(activePlatform);
  const visibleTab = selectedTab ?? activeTab;
  const gmailConnected = channel?.gmailStatus === "connected";
  const coparentName = identity?.displayName || family?.name || channel?.coparentName || "";
  const coparentEmail = family?.email || channel?.coparentEmails[0] || "";
  const connected = family?.status === "connected" || Boolean(identity?.userId);
  const canInvite = family?.status === "not_invited" || family?.status === "invited" || family?.status === "external";
  const registered = channel?.registeredCommunicationEmail ?? null;
  const gmailAddress = channel?.gmailAddress ?? null;
  const emailMismatch = registeredEmailMismatch(registered, gmailAddress);
  const gmailActionLabel = gmailAccountActionLabel(channel?.gmailStatus);
  const senders = presentCivilCommunicatorSenders(channel?.civilCommunicatorSenders ?? []);
  const readiness = civilCommunicatorReadiness({
    setupComplete: channel?.civilCommunicatorSetupComplete === true,
    gmailConnected,
    registeredEmail: registered,
    senderCount: senders.length,
  });
  const gmailHealth = gmailConnectionLabel(channel?.gmailStatus);
  const checkingLabel = automaticCheckingLabel(gmailConnected);

  const tabIcon = useMemo(
    () => ({
      myvow: <MessageSquare className="h-4 w-4" />,
      email: <Mail className="h-4 w-4" />,
      civil_communicator: <Shield className="h-4 w-4" />,
    }),
    []
  );

  async function syncNow() {
    setBusy(true);
    try {
      const res = await fetch("/api/gmail/sync", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "Mail could not be checked.");
        await load();
        return;
      }
      showSuccessToast("Mail check finished.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      const res = await fetch("/api/gmail/disconnect", { method: "POST" });
      if (!res.ok) {
        showErrorToast("Gmail could not be disconnected.");
        return;
      }
      showSuccessToast("Gmail disconnected.");
      setConfirmDisconnect(false);
      setAdvancedOpen(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function startGmailAuth() {
    window.location.href = "/api/gmail/oauth/start";
  }

  function beginRegisteredEdit() {
    editingRegisteredRef.current = true;
    setRegisteredEmail(channel?.registeredCommunicationEmail ?? "");
    setEditingRegistered(true);
  }

  function cancelRegisteredEdit() {
    editingRegisteredRef.current = false;
    setRegisteredEmail(channel?.registeredCommunicationEmail ?? "");
    setEditingRegistered(false);
  }

  async function activatePlatform(platform: CommunicationPlatform) {
    setBusy(true);
    try {
      const res = await fetch("/api/communication-channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          communicationPlatform: platform,
          registeredCommunicationEmail: channel?.registeredCommunicationEmail || null,
          civilCommunicatorReplyAddress: channel?.civilCommunicatorReplyAddress,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "The communication channel could not be changed.");
        return;
      }
      showSuccessToast(`${tabLabel(tabForPlatform(platform))} is now the active channel.`);
      setPendingPlatform(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function requestActivate(tab: ChannelTabId) {
    const platform = platformForTab(tab);
    if (!activationRequiresConfirmation(activePlatform, platform)) return;
    setPendingPlatform(platform);
  }

  async function saveRegisteredEmail() {
    setBusy(true);
    try {
      const res = await fetch("/api/communication-channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registeredCommunicationEmail: registeredEmail.trim() || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "The registered email could not be saved.");
        return;
      }
      showSuccessToast("Registered email saved.");
      editingRegisteredRef.current = false;
      setEditingRegistered(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function addSender() {
    const email = senderEmail.trim();
    if (!email) return;
    const res = await fetch("/api/civil-communicator/senders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showErrorToast(body.error ?? "The sender could not be saved.");
      return;
    }
    setSenderEmail("");
    await load();
  }

  async function removeSender(id: string, email: string) {
    const res = await fetch("/api/civil-communicator/senders", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, email }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showErrorToast(body.error ?? "The sender could not be removed.");
      return;
    }
    await load();
  }

  async function inviteCoparent() {
    const email = inviteEmail.trim();
    if (!email) {
      showErrorToast("Enter the co-parent's email address.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/cases/invite-coparent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name: coparentName || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "The invitation could not be sent.");
        return;
      }
      showSuccessToast("Invitation sent.");
      setInviteOpen(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function resendInvite() {
    if (!family?.id) return;
    setBusy(true);
    try {
      const res = await fetch("/api/cases/invite-coparent/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: family.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "The invitation could not be resent.");
        return;
      }
      showSuccessToast("Invitation sent.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  function ActivateButton({ tab }: { tab: ChannelTabId }) {
    if (activeTab === tab) return null;
    return (
      <SettingsActionButton type="button" variant="primary"
        onClick={() => requestActivate(tab)}
        disabled={busy}
      >
        Activate Channel
      </SettingsActionButton>
    );
  }

  return (
    <div className={`${SETTINGS_MAX_WIDTH} space-y-6`}>
      {loadError ? (
        <div className="space-y-2.5">
          <p className="text-sm text-[#C3442D]">{loadError}</p>
          <SettingsActionButton type="button" onClick={() => void load()}>
            Try again
          </SettingsActionButton>
        </div>
      ) : null}

      {!channel && !loadError ? <p className={SETTINGS_SUPPORTING}>Loading communication settings…</p> : null}

      {channel ? (
        <>
          <SettingsTabs
            tabs={CHANNEL_TABS.map((tab) => ({
              id: tab.id,
              label: tab.label,
              icon: tabIcon[tab.id],
              badge: activeTab === tab.id ? <span className="text-[13px] font-medium text-[#5B7A52]">Active</span> : null,
            }))}
            value={visibleTab}
            onChange={(tab) => {
              setSelectedTab(tab);
              setInviteOpen(false);
              setAdvancedOpen(false);
              cancelRegisteredEdit();
            }}
          />

          {visibleTab === "myvow" ? (
            <div>
              <ChannelOverview
                icon={<MessageSquare className="h-5 w-5" />}
                title="MyVow"
                active={activeTab === "myvow"}
                description="Message your co-parent directly in MyVow. Sage can help you write, and the conversation stays in your family record."
              />

              <ChannelSection title="Connection" icon={Link2}>
                <div className="space-y-2.5">
                  <Field label="Co-parent" value={coparentName} />
                  <Field label="Participation" value={participationLabel(identity?.participationKind, connected)} />
                  <Field
                    label="Connection"
                    value={invitationLabel(family?.status)}
                    action={
                      <>
                        {canInvite && family?.status !== "invited" ? (
                          <SettingsActionButton type="button" onClick={() => setInviteOpen((open) => !open)}>
                            Invite Co-parent
                          </SettingsActionButton>
                        ) : null}
                        {family?.status === "invited" ? (
                          <SettingsActionButton type="button" onClick={() => void resendInvite()} disabled={busy}>
                            Resend invitation
                          </SettingsActionButton>
                        ) : null}
                      </>
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <ActivateButton tab="myvow" />
                </div>
                {inviteOpen ? (
                  <div className="space-y-2.5">
                    <p className={SETTINGS_SUPPORTING}>
                      An invitation is sent only when you choose to send it. Viewing this tab does not invite anyone.
                    </p>
                    <SettingsInput
                      value={inviteEmail}
                      onChange={(event) => setInviteEmail(event.target.value)}
                      placeholder="Co-parent email"
                    />
                    <SettingsActionButton type="button" variant="primary" onClick={() => void inviteCoparent()} disabled={busy}>
                      Send invitation
                    </SettingsActionButton>
                  </div>
                ) : null}
              </ChannelSection>
            </div>
          ) : null}

          {visibleTab === "email" ? (
            <div>
              <ChannelOverview
                icon={<Mail className="h-5 w-5" />}
                title="Email"
                active={activeTab === "email"}
                badge={
                  <SettingsStatus
                    label={gmailHealth}
                    tone={gmailConnected ? "ready" : channel.gmailStatus === "expired" ? "warn" : "muted"}
                  />
                }
                description="Connect your own Gmail so MyVow can keep co-parent email in your family record."
              />

              <ChannelSection title="Connection" icon={Link2}>
                <div className="space-y-2.5">
                  <Field
                    label="Connected email"
                    value={gmailAddress ?? ""}
                    action={
                      <SettingsActionButton type="button" variant="primary"
                        onClick={startGmailAuth}
                        disabled={busy || channel.configured === false}
                      >
                        {gmailActionLabel}
                      </SettingsActionButton>
                    }
                  />
                  <Field label="Automatic mail checking" value={checkingLabel} />
                  <Field
                    label="Last successful check"
                    value={formatLocalSyncTime(channel.lastSuccessfulSyncAt)}
                    action={
                      gmailConnected ? (
                        <SettingsActionButton type="button" onClick={() => void syncNow()} disabled={busy}>
                          Check Now
                        </SettingsActionButton>
                      ) : null
                    }
                  />
                  <Field label="Co-parent email" value={coparentEmail} />
                  {channel.lastError ? <p className="text-sm text-[#C3442D]">{channel.lastError}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <ActivateButton tab="email" />
                </div>
              </ChannelSection>

              <ChannelSection
                title="MyVow email address"
                description="A dedicated MyVow address for co-parent email will be available here. It is not ready yet."
                icon={Mail}
              >
                <SettingsStatus label="Coming soon" tone="muted" />
              </ChannelSection>

              {gmailConnected || channel.gmailStatus === "expired" ? (
                <div className="border-t border-[#E8E4DC] pt-6">
                  <button type="button" className="text-sm font-medium text-[#5B7A52] hover:underline" onClick={() => setAdvancedOpen((open) => !open)}>
                    {advancedOpen ? "Hide Advanced Settings" : "Advanced Settings"}
                  </button>
                  {advancedOpen ? (
                    <div className="mt-3">
                      <SettingsActionButton type="button" onClick={() => setConfirmDisconnect(true)} disabled={busy}>
                        Disconnect Gmail
                      </SettingsActionButton>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {visibleTab === "civil_communicator" ? (
            <div>
              <ChannelOverview
                icon={<Shield className="h-5 w-5" />}
                title="Civil Communicator"
                active={activeTab === "civil_communicator"}
                badge={
                  <SettingsStatus
                    label={readiness.configuration}
                    tone={readiness.configuration === "Ready" ? "ready" : "warn"}
                  />
                }
                description="Use Civil Communicator for co-parent messages. Sage can help you review and keep the record. MyVow reads those messages from your connected Gmail."
              />

              <ChannelSection title="Connection" icon={Link2}>
                <div className="space-y-2.5">
                  {editingRegistered ? (
                    <SettingsRow
                      label="Registered email"
                      value={
                        <div className="w-full space-y-2">
                          <SettingsInput
                            value={registeredEmail}
                            onChange={(event) => setRegisteredEmail(event.target.value)}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <SettingsActionButton type="button" variant="primary" onClick={() => void saveRegisteredEmail()} disabled={busy}>
                              Save
                            </SettingsActionButton>
                            <SettingsActionButton type="button" onClick={cancelRegisteredEdit} disabled={busy}>
                              Cancel
                            </SettingsActionButton>
                          </div>
                        </div>
                      }
                    />
                  ) : (
                    <SettingsEditableRow
                      label="Registered email"
                      value={visibleFieldValue(registered ?? "")}
                      onAction={beginRegisteredEdit}
                    />
                  )}
                  <p className={SETTINGS_SUPPORTING}>
                    The registered email must match the address configured in Civil Communicator.
                  </p>
                  {emailMismatch ? (
                    <p className="text-sm text-[#C3442D]">
                      The registered email does not match the connected Gmail account. MyVow will not send Civil Communicator messages until these addresses match.
                    </p>
                  ) : null}
                  <Field label="Co-parent" value={coparentName} />
                  <Field
                    label="Connected Gmail"
                    value={gmailAddress ?? ""}
                    action={
                      <SettingsActionButton type="button" variant="primary"
                        onClick={startGmailAuth}
                        disabled={busy || channel.configured === false}
                      >
                        {gmailActionLabel}
                      </SettingsActionButton>
                    }
                  />
                  <Field label="Gmail connection" value={gmailHealth} />
                  <Field label="Automatic mail checking" value={checkingLabel} />
                  <Field
                    label="Last successful check"
                    value={formatLocalSyncTime(channel.lastSuccessfulSyncAt)}
                    action={
                      gmailConnected ? (
                        <SettingsActionButton type="button" onClick={() => void syncNow()} disabled={busy}>
                          Check Now
                        </SettingsActionButton>
                      ) : null
                    }
                  />
                  {channel.lastError ? <p className="text-sm text-[#C3442D]">{channel.lastError}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <ActivateButton tab="civil_communicator" />
                </div>
              </ChannelSection>

              <ChannelSection
                title="Authorized senders"
                description="MyVow imports Civil Communicator mail from these confirmed sender addresses."
                icon={Users}
              >
                <ul className="divide-y divide-[#E8E4DC] overflow-hidden rounded-md border border-[#E8E4DC]">
                  {senders.map((sender) => (
                    <li key={sender.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="text-sm leading-5 text-[#2D3436] break-all">{sender.email}</span>
                      {sender.standard ? (
                        <span className="shrink-0 text-[13px] text-[#5C6568]">Standard</span>
                      ) : (
                        <button
                          type="button"
                          className="shrink-0 text-sm text-[#5B7A52] hover:underline"
                          onClick={() => void removeSender(sender.id, sender.email)}
                        >
                          Remove
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <SettingsInput
                    value={senderEmail}
                    onChange={(event) => setSenderEmail(event.target.value)}
                    placeholder="Add a confirmed sender"
                  />
                  <SettingsActionButton type="button" onClick={() => void addSender()}>
                    Add Sender
                  </SettingsActionButton>
                </div>
              </ChannelSection>

              {gmailConnected || channel.gmailStatus === "expired" ? (
                <div className="border-t border-[#E8E4DC] pt-6">
                  <button type="button" className="text-sm font-medium text-[#5B7A52] hover:underline" onClick={() => setAdvancedOpen((open) => !open)}>
                    {advancedOpen ? "Hide Advanced Settings" : "Advanced Settings"}
                  </button>
                  {advancedOpen ? (
                    <div className="mt-3">
                      <SettingsActionButton type="button" onClick={() => setConfirmDisconnect(true)} disabled={busy}>
                        Disconnect Gmail
                      </SettingsActionButton>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {confirmDisconnect ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setConfirmDisconnect(false); }}>
          <div className="w-full max-w-md rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Disconnect Gmail?</h2>
            <p className="text-sm text-[#5C6568]">
              MyVow will stop reading mail from this Gmail account. Existing messages and records stay in place.
            </p>
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setConfirmDisconnect(false)}>
                Cancel
              </SettingsActionButton>
              <SettingsActionButton type="button" variant="primary"
                disabled={busy}
                onClick={() => void disconnect()}
              >
                Disconnect Gmail
              </SettingsActionButton>
            </div>
          </div>
        </div>
      ) : null}

      {pendingPlatform ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setPendingPlatform(null); }}>
          <div className="w-full max-w-md rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-[#2D3436]">Activate {tabLabel(tabForPlatform(pendingPlatform))}?</h2>
            <p className="text-sm text-[#5C6568]">
              This changes how new co-parent messages are sent. Your current connections, messages, and records stay in place.
            </p>
            <div className="flex justify-end gap-2">
              <SettingsActionButton type="button" onClick={() => setPendingPlatform(null)}>
                Cancel
              </SettingsActionButton>
              <SettingsActionButton type="button" variant="primary"
                disabled={busy}
                onClick={() => void activatePlatform(pendingPlatform)}
              >
                Activate Channel
              </SettingsActionButton>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
