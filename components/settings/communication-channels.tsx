"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";

type NotificationPreferences = {
  incomingCommunications: boolean;
  rejectedOrRevision: boolean;
  parentingMatters: boolean;
  appointmentReminders: boolean;
  outstandingSummaries: boolean;
  connectionFailures: boolean;
};

type ChannelState = {
  configured: boolean;
  migrationRequired: boolean;
  activeChannelLabels: string[];
  connectedEmail: string | null;
  connectionStatus: string;
  lastSuccessfulSyncAt: string | null;
  lastError: string | null;
  gmailAddress: string | null;
  gmailStatus: string;
  gmailSelected: boolean;
  ingestEmail: string | null;
  loginEmail: string | null;
  notificationEmail: string | null;
  coparentEmails: string[];
  civilCommunicatorSenders: { id: string; email: string }[];
  civilCommunicatorSetupComplete: boolean;
  historicalImportSupported: boolean;
  pushNotificationsSupported: boolean;
  plannedChannels: { id: string; available: boolean; reason: string }[];
  notificationPreferences: NotificationPreferences;
};

const PREF_LABELS: { key: keyof NotificationPreferences; label: string }[] = [
  { key: "incomingCommunications", label: "New incoming communications" },
  { key: "rejectedOrRevision", label: "Rejected communications or communications requiring revision" },
  { key: "parentingMatters", label: "Parenting matters requiring attention" },
  { key: "appointmentReminders", label: "Appointment reminders" },
  { key: "outstandingSummaries", label: "Outstanding-item summaries" },
  { key: "connectionFailures", label: "Connection failures and expired authorization" },
];

function statusLabel(status: string): string {
  if (status === "connected") return "Connected";
  if (status === "expired") return "Authorization expired";
  if (status === "sync_failed") return "Synchronization failed";
  if (status === "migration_required") return "Migration required";
  return "Not connected";
}

export function CommunicationChannels() {
  const [channel, setChannel] = useState<ChannelState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [senderEmail, setSenderEmail] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/communication-channels");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(
          (body as { error?: string }).error ??
            "Communication channel settings could not be loaded. Refresh the page or try again."
        );
        return;
      }
      setChannel(body as ChannelState);
      setLoadError(null);
    } catch {
      setLoadError("Communication channel settings could not be loaded. Refresh the page or try again.");
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const gmail = params.get("gmail");
    if (gmail === "connected") showSuccessToast("Gmail connected.");
    if (gmail && gmail !== "connected") showErrorToast("Gmail could not be connected.");
  }, [load]);

  async function syncNow() {
    setBusy(true);
    try {
      const res = await fetch("/api/gmail/sync", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showErrorToast(body.error ?? "Gmail sync failed.");
        await load();
        return;
      }
      showSuccessToast(
        `Retrieved ${body.retrieved ?? 0} · authorized ${body.authorized ?? 0} · imported ${body.imported ?? 0} · duplicates skipped ${body.duplicated ?? 0} · unauthorized skipped ${body.unauthorized ?? 0} · failed ${body.failed ?? 0}`
      );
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
      showSuccessToast("Gmail disconnected. Reconnect or change the channel before sending.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function useExistingIngest() {
    setBusy(true);
    try {
      const res = await fetch("/api/communication-channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changeChannel: "existing_ingest" }),
      });
      if (!res.ok) {
        showErrorToast("The communication channel could not be changed.");
        return;
      }
      showSuccessToast("Gmail disconnected. Historical records were kept.");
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

  async function savePreference(key: keyof NotificationPreferences, value: boolean) {
    if (!channel) return;
    const next = { ...channel.notificationPreferences, [key]: value };
    setChannel({ ...channel, notificationPreferences: next });
    const res = await fetch("/api/communication-channels", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationPreferences: next }),
    });
    if (!res.ok) {
      showErrorToast("Notification preferences could not be saved.");
      await load();
    }
  }

  const gmailConnected = channel?.gmailStatus === "connected";
  const gmailSelected = channel?.gmailSelected === true || gmailConnected;
  const gmailUnavailable = gmailSelected && !gmailConnected;

  return (
    <div className="space-y-5">
      {loadError ? (
        <div className="space-y-2">
          <p className="text-sm text-[#C3442D]">{loadError}</p>
          <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void load()}>
            Retry loading communication channels
          </Button>
        </div>
      ) : null}
      <div className="space-y-2">
        <Label className="text-xs font-medium text-foreground-secondary">Active communication method</Label>
        <p className="text-sm text-foreground">
          {(channel?.activeChannelLabels ?? ["Direct MyVow messaging"]).join(" · ")}
        </p>
        <p className="text-xs text-foreground-secondary">
          Direct MyVow messaging stays available. Communication setup is optional and does not
          block calendars, expenses, documents, Sage, or other parenting administration.
        </p>
      </div>

      <div className="space-y-1">
        <Label className="text-xs font-medium text-foreground-secondary">Connected email address</Label>
        <p className="text-sm text-foreground">{channel?.connectedEmail ?? "No external communication address is active."}</p>
        <p className="text-xs text-foreground-secondary">
          Login email: {channel?.loginEmail ?? "Not recorded"}. Notification email:{" "}
          {channel?.notificationEmail ?? "Not recorded"}. These stay separate from the communication address.
        </p>
      </div>

      <div className="space-y-1">
        <Label className="text-xs font-medium text-foreground-secondary">Connection and synchronization</Label>
        <p className="text-sm text-foreground">{statusLabel(channel?.connectionStatus ?? "not_connected")}</p>
        <p className="text-xs text-foreground-secondary">
          Last successful synchronization: {channel?.lastSuccessfulSyncAt ?? "None yet"}
        </p>
        <p className="text-xs text-foreground-secondary">
          Connected Gmail synchronizes automatically about every fifteen minutes, including when you are signed out.
          Use Sync authorized mail only if you need to retry immediately.
        </p>
        {channel?.lastError ? (
          <p className="text-xs text-[#C3442D]">{channel.lastError}</p>
        ) : null}
        {channel?.migrationRequired ? (
          <p className="text-xs text-[#C3442D]">
            Apply the evidence, Gmail, and communication-channel migrations before connecting.
          </p>
        ) : null}
      </div>

      <div className="space-y-1">
        <Label className="text-xs font-medium text-foreground-secondary">Configured co-parent email addresses</Label>
        {(channel?.coparentEmails ?? []).length > 0 ? (
          <ul className="text-sm text-foreground space-y-1">
            {channel?.coparentEmails.map((email) => (
              <li key={email}>{email}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground">No co-parent communication addresses are on file.</p>
        )}
      </div>

      <div className="border-t border-border pt-4 space-y-2">
        <Label className="text-xs font-medium text-foreground-secondary">Connected Gmail</Label>
        <p className="text-xs text-foreground-secondary">
          Connect a parent-owned Gmail account. A dedicated parenting mailbox is recommended.
          You can create a separate Gmail account if needed. You keep independent access to that
          mailbox. MyVow requests permission to read authorized parenting mail and to send only
          messages you approve. Imported mail may be processed to preserve evidence and support Sage review.
        </p>
        {gmailConnected ? (
          <p className="text-sm text-foreground">Connected as {channel?.gmailAddress}</p>
        ) : gmailSelected ? (
          <p className="text-sm text-foreground">Gmail is the selected channel and is not available.</p>
        ) : (
          <p className="text-sm text-foreground">Gmail is not connected.</p>
        )}
        {channel?.gmailStatus === "expired" ? (
          <p className="text-xs text-[#C3442D]">Gmail authorization expired. Reconnect to resume sync and send.</p>
        ) : null}
        {gmailUnavailable && channel?.gmailStatus !== "expired" ? (
          <p className="text-xs text-[#C3442D]">Reconnect Gmail or change the communication channel before sending.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="rounded-full h-8 text-xs"
            onClick={() => {
              window.location.href = "/api/gmail/oauth/start";
            }}
            disabled={busy || channel?.configured === false}
          >
            {gmailConnected ? "Reconnect Gmail" : "Connect Gmail"}
          </Button>
          {gmailConnected ? (
            <>
              <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void syncNow()} disabled={busy}>
                Sync authorized mail
              </Button>
              <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void disconnect()} disabled={busy}>
                Disconnect
              </Button>
            </>
          ) : null}
          {gmailSelected && channel?.ingestEmail ? (
            <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void useExistingIngest()} disabled={busy}>
              Change to current case ingest email
            </Button>
          ) : null}
        </div>
        {channel?.configured === false ? (
          <p className="text-xs text-foreground-secondary">
            Gmail connection is not configured on this server yet.
          </p>
        ) : null}
      </div>

      <div className="border-t border-border pt-4 space-y-2">
        <Label className="text-xs font-medium text-foreground-secondary">
          External communication platform
        </Label>
        <p className="text-sm text-foreground">Civil Communicator</p>
        <p className="text-xs text-foreground-secondary">
          Civil Communicator remains the required communication and review platform when your
          order requires it. Register the connected parenting Gmail in Civil Communicator.
          Add only the confirmed Civil Communicator sender addresses below. This does not change
          your Civil Communicator registration. Setup is complete only after a confirmed sender
          is saved, Gmail is connected, and a synchronization has succeeded.
        </p>
        <p className="text-sm text-foreground">
          {channel?.civilCommunicatorSetupComplete
            ? "Civil Communicator setup is complete."
            : "Civil Communicator setup is not complete."}
        </p>
        <ul className="text-sm text-foreground space-y-1">
          {(channel?.civilCommunicatorSenders ?? []).map((sender) => (
            <li key={sender.id}>{sender.email}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <input
            value={senderEmail}
            onChange={(event) => setSenderEmail(event.target.value)}
            placeholder="sender@example.com"
            className="flex h-9 rounded-md border border-input bg-background px-2 py-1 text-sm w-full max-w-xs"
          />
          <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void addSender()}>
            Add sender
          </Button>
        </div>
      </div>

      <div className="border-t border-border pt-4 space-y-2">
        <Label className="text-xs font-medium text-foreground-secondary">Notification preferences</Label>
        <p className="text-xs text-foreground-secondary">
          Email notices stay neutral and do not include message text. Push notifications will be
          added with the native apps.
        </p>
        {PREF_LABELS.map((item) => (
          <label key={item.key} className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={channel?.notificationPreferences[item.key] ?? item.key !== "outstandingSummaries"}
              onChange={(event) => void savePreference(item.key, event.target.checked)}
              className="rounded border-input"
            />
            {item.label}
          </label>
        ))}
      </div>

      <div className="border-t border-border pt-4 space-y-1">
        <Label className="text-xs font-medium text-foreground-secondary">Historical communication import</Label>
        <p className="text-sm text-foreground">
          {channel?.historicalImportSupported
            ? "Historical import is available."
            : "Historical import is not available in the pilot."}
        </p>
      </div>

      {(channel?.plannedChannels ?? []).map((planned) => (
        <p key={planned.id} className="text-xs text-foreground-secondary">
          {planned.reason}
        </p>
      ))}
    </div>
  );
}
