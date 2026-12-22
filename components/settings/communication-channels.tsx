"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Mail, MessageSquare, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import {
  CHANNEL_TABS,
  activationRequiresConfirmation,
  civilCommunicatorReadiness,
  formatLocalSyncTime,
  invitationLabel,
  participationLabel,
  platformForTab,
  sameEmail,
  tabForPlatform,
  tabLabel,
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
  civilCommunicatorSenders: { id: string; email: string }[];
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <p className="text-xs text-foreground-secondary">{label}</p>
      <p className="text-sm text-foreground sm:text-right break-all">{value}</p>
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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [pendingPlatform, setPendingPlatform] = useState<CommunicationPlatform | null>(null);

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
      setRegisteredEmail(next.registeredCommunicationEmail ?? next.gmailAddress ?? "");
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
  const coparentName = identity?.displayName || family?.name || channel?.coparentName || "Not set";
  const coparentEmail = family?.email || channel?.coparentEmails[0] || "Not set";
  const connected = family?.status === "connected" || Boolean(identity?.userId);
  const canInvite = family?.status === "not_invited" || family?.status === "invited" || family?.status === "external";
  const registered = channel?.registeredCommunicationEmail ?? null;
  const gmailAddress = channel?.gmailAddress ?? null;
  const showGmailSeparately = Boolean(gmailAddress) && !sameEmail(gmailAddress, registered);
  const readiness = civilCommunicatorReadiness({
    setupComplete: channel?.civilCommunicatorSetupComplete === true,
    gmailConnected,
    registeredEmail: registered,
    senderCount: channel?.civilCommunicatorSenders.length ?? 0,
  });

  const tabIcon = useMemo(
    () => ({
      myvow: <MessageSquare className="h-3.5 w-3.5" />,
      email: <Mail className="h-3.5 w-3.5" />,
      civil_communicator: <Shield className="h-3.5 w-3.5" />,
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
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function activatePlatform(platform: CommunicationPlatform) {
    setBusy(true);
    try {
      const res = await fetch("/api/communication-channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          communicationPlatform: platform,
          registeredCommunicationEmail: registeredEmail.trim() || channel?.registeredCommunicationEmail || null,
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
        body: JSON.stringify({ email, name: coparentName !== "Not set" ? coparentName : undefined }),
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
    if (activeTab === tab) {
      return <p className="text-xs text-[#5B7A52]">This is your active channel.</p>;
    }
    return (
      <Button
        type="button"
        size="sm"
        className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
        onClick={() => requestActivate(tab)}
        disabled={busy}
      >
        Activate Channel
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      {loadError ? (
        <div className="space-y-2">
          <p className="text-sm text-[#C3442D]">{loadError}</p>
          <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : null}

      {!channel && !loadError ? <p className="text-sm text-foreground-secondary">Loading communication settings…</p> : null}

      {channel ? (
      <>
      <div className="flex gap-1 overflow-x-auto border-b border-[#E8E4DC] pb-px">
        {CHANNEL_TABS.map((tab) => {
          const selected = visibleTab === tab.id;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSelectedTab(tab.id);
                setAdvancedOpen(false);
                setManageOpen(false);
                setInviteOpen(false);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${
                selected
                  ? "border-[#5B7A52] text-[#3D3D3D] font-medium"
                  : "border-transparent text-foreground-secondary hover:text-foreground"
              }`}
            >
              {tabIcon[tab.id]}
              {tab.label}
              {active ? <span className="text-[11px] font-medium text-[#5B7A52]">Active</span> : null}
            </button>
          );
        })}
      </div>

      {visibleTab === "myvow" ? (
        <div className="divide-y divide-[#E8E4DC]">
          <p className="pb-3 text-sm text-foreground-secondary">
            Message your co-parent directly in MyVow. Sage can help you write, and the conversation stays in your family record.
          </p>
          <Row label="Co-parent" value={coparentName} />
          <Row label="Participation" value={participationLabel(identity?.participationKind, connected)} />
          <Row label="Connection" value={invitationLabel(family?.status)} />
          <div className="flex flex-wrap items-center gap-2 pt-3">
            {canInvite && family?.status !== "invited" ? (
              <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => setInviteOpen((open) => !open)}>
                Invite Co-parent
              </Button>
            ) : null}
            {family?.status === "invited" ? (
              <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void resendInvite()} disabled={busy}>
                Resend invitation
              </Button>
            ) : null}
            <ActivateButton tab="myvow" />
          </div>
          {inviteOpen ? (
            <div className="space-y-2 pt-3">
              <p className="text-xs text-foreground-secondary">
                An invitation is sent only when you choose to send it. Viewing this tab does not invite anyone.
              </p>
              <input
                value={inviteEmail}
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="Co-parent email"
                className="flex h-9 w-full max-w-sm rounded-md border border-input bg-background px-2 py-1 text-sm"
              />
              <Button type="button" size="sm" className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white" onClick={() => void inviteCoparent()} disabled={busy}>
                Send invitation
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {visibleTab === "email" ? (
        <div className="space-y-4">
          <div className="divide-y divide-[#E8E4DC]">
            <p className="pb-2 text-sm font-medium text-foreground">Connect your own Gmail</p>
            <Row label="Connected email" value={gmailAddress ?? "Not connected"} />
            <Row
              label="Status"
              value={
                gmailConnected
                  ? "Connected"
                  : channel?.gmailStatus === "expired"
                    ? "Reconnect needed"
                    : "Not connected"
              }
            />
            <Row label="Last checked" value={formatLocalSyncTime(channel?.lastSuccessfulSyncAt)} />
            <Row label="Co-parent email" value={coparentEmail} />
            <div className="flex flex-wrap items-center gap-2 py-3">
              <Button
                size="sm"
                className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                onClick={() => {
                  window.location.href = "/api/gmail/oauth/start";
                }}
                disabled={busy || channel?.configured === false}
              >
                {gmailConnected || channel?.gmailStatus === "expired" ? "Reconnect" : "Connect Gmail"}
              </Button>
              {gmailConnected ? (
                <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void disconnect()} disabled={busy}>
                  Disconnect
                </Button>
              ) : null}
              <ActivateButton tab="email" />
            </div>
          </div>

          <div className="border-t border-[#E8E4DC] pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">Use a MyVow email address</p>
              <span className="text-[11px] text-foreground-secondary">Coming soon</span>
            </div>
            <p className="mt-1 text-sm text-foreground-secondary">
              A dedicated MyVow address for co-parent email will be available here. It is not ready yet.
            </p>
          </div>

          <div className="border-t border-[#E8E4DC] pt-2">
            <button type="button" className="text-xs text-[#5B7A52] hover:underline" onClick={() => setAdvancedOpen((open) => !open)}>
              {advancedOpen ? "Hide advanced settings" : "Advanced settings"}
            </button>
            {advancedOpen ? (
              <div className="mt-2 space-y-2">
                <p className="text-xs text-foreground-secondary">
                  MyVow checks connected Gmail automatically, including when you are signed out.
                </p>
                {channel?.lastError ? <p className="text-xs text-[#C3442D]">{channel.lastError}</p> : null}
                {gmailConnected ? (
                  <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void syncNow()} disabled={busy}>
                    Check mail now
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {visibleTab === "civil_communicator" ? (
        <div className="space-y-3">
          <p className="text-sm text-foreground-secondary">
            Use Civil Communicator for co-parent messages, and let Sage help you review and keep the record.
            MyVow reads those messages from your connected Gmail. It does not sign in to Civil Communicator.
          </p>
          <div className="divide-y divide-[#E8E4DC]">
            <Row label="Setup" value={readiness.configuration} />
            <Row label="Mail connection" value={readiness.connection} />
            <Row label="Co-parent" value={coparentName} />
            <Row label="Registered email" value={registered ?? "Not set"} />
            {showGmailSeparately ? <Row label="Connected Gmail" value={gmailAddress ?? "Not connected"} /> : null}
            <Row label="Automatic checking" value={gmailConnected ? "On" : "Off"} />
            <Row label="Last checked" value={formatLocalSyncTime(channel?.lastSuccessfulSyncAt)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => setManageOpen((open) => !open)}>
              Manage Connection
            </Button>
            <ActivateButton tab="civil_communicator" />
          </div>
          {manageOpen ? (
            <div className="space-y-2 border-t border-[#E8E4DC] pt-3">
              <p className="text-xs text-foreground-secondary">
                Connect the Gmail address registered with Civil Communicator. Saving this address does not change your active channel.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                  onClick={() => {
                    window.location.href = "/api/gmail/oauth/start";
                  }}
                  disabled={busy || channel?.configured === false}
                >
                  {gmailConnected || channel?.gmailStatus === "expired" ? "Reconnect Gmail" : "Connect Gmail"}
                </Button>
              </div>
              <label className="block text-xs text-foreground-secondary">Registered communication email</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={registeredEmail}
                  onChange={(event) => setRegisteredEmail(event.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
                />
                <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void saveRegisteredEmail()} disabled={busy}>
                  Save
                </Button>
              </div>
            </div>
          ) : null}
          <div className="border-t border-[#E8E4DC] pt-2">
            <button type="button" className="text-xs text-[#5B7A52] hover:underline" onClick={() => setAdvancedOpen((open) => !open)}>
              {advancedOpen ? "Hide advanced settings" : "Advanced settings"}
            </button>
            {advancedOpen ? (
              <div className="mt-2 space-y-3">
                <div>
                  <p className="text-xs text-foreground-secondary">Confirmed Civil Communicator senders</p>
                  <ul className="mt-1 space-y-1 text-sm text-foreground">
                    {(channel?.civilCommunicatorSenders ?? []).map((sender) => (
                      <li key={sender.id}>{sender.email}</li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={senderEmail}
                      onChange={(event) => setSenderEmail(event.target.value)}
                      placeholder="Add a confirmed sender"
                      className="flex h-9 w-full max-w-xs rounded-md border border-input bg-background px-2 py-1 text-sm"
                    />
                    <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void addSender()}>
                      Add sender
                    </Button>
                  </div>
                </div>
                <Row label="Outgoing routing address" value={channel?.civilCommunicatorReplyAddress ?? "Not set"} />
                {channel?.lastError ? <p className="text-xs text-[#C3442D]">{channel.lastError}</p> : null}
                {gmailConnected ? (
                  <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void syncNow()} disabled={busy}>
                    Check mail now
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      </>
      ) : null}

      {pendingPlatform ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(event) => { if (event.target === event.currentTarget) setPendingPlatform(null); }}>
          <div className="w-full max-w-md rounded-card border border-border bg-background p-4 space-y-3 shadow-card">
            <h2 className="font-heading text-lg font-semibold text-foreground">Activate {tabLabel(tabForPlatform(pendingPlatform))}?</h2>
            <p className="text-sm text-foreground-secondary">
              This changes how new co-parent messages are sent. Your current connections, messages, and records stay in place.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full h-8 text-xs" onClick={() => setPendingPlatform(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-full h-8 text-xs bg-[#7B9E87] hover:bg-[#6A8A78] text-white"
                disabled={busy}
                onClick={() => void activatePlatform(pendingPlatform)}
              >
                Activate Channel
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
