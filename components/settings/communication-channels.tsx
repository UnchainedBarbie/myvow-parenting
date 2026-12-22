"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Copy, Mail, MessageSquare, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import { CoparentManagement } from "@/components/settings/coparent-management";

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
  documentForwardingAddress: string | null;
  coparentEmails: string[];
  coparentName: string | null;
  civilCommunicatorSenders: { id: string; email: string }[];
  civilCommunicatorSetupComplete: boolean;
  communicationPlatform: "ordinary_email" | "civil_communicator" | "direct_myvow";
  registeredCommunicationEmail: string | null;
  civilCommunicatorReplyAddress: string | null;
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

function badgeClass(tone: "green" | "amber" | "gray"): string {
  if (tone === "green") return "bg-[#E7F0E3] text-[#3F6B38]";
  if (tone === "amber") return "bg-[#F8EFD9] text-[#8A6A2F]";
  return "bg-[#F1F1F1] text-[#6B6B6B]";
}

function Badge({ tone, children }: { tone: "green" | "amber" | "gray"; children: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badgeClass(tone)}`}>
      {children}
    </span>
  );
}

function statusTone(status: string): "green" | "amber" | "gray" {
  if (status === "connected") return "green";
  if (status === "expired" || status === "sync_failed" || status === "migration_required") return "amber";
  return "gray";
}

function statusLabel(status: string): string {
  if (status === "connected") return "Connected";
  if (status === "expired") return "Authorization expired";
  if (status === "sync_failed") return "Synchronization failed";
  if (status === "migration_required") return "Migration required";
  return "Not connected";
}

function Card({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#E8E4DC] bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[#5B7A52]">{icon}</span>
        <h3 className="text-sm font-medium text-[#3D3D3D]">{title}</h3>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function CommunicationChannels() {
  const [channel, setChannel] = useState<ChannelState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [senderEmail, setSenderEmail] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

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
      const next = body as ChannelState;
      setChannel(next);
      setRegisteredEmail(next.registeredCommunicationEmail ?? next.gmailAddress ?? "");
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
    function onIdentityChanged() {
      void load();
    }
    window.addEventListener("myvow:coparent-identity-changed", onIdentityChanged);
    return () => window.removeEventListener("myvow:coparent-identity-changed", onIdentityChanged);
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

  async function savePlatform(platform: ChannelState["communicationPlatform"]) {
    const res = await fetch("/api/communication-channels", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        communicationPlatform: platform,
        registeredCommunicationEmail: registeredEmail.trim() || null,
        civilCommunicatorReplyAddress: channel?.civilCommunicatorReplyAddress,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showErrorToast(body.error ?? "The communication platform could not be saved.");
      return;
    }
    showSuccessToast("Communication platform saved.");
    await load();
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

  async function copyAddress(value: string | null | undefined) {
    const text = (value ?? "").trim();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    showSuccessToast("Address copied.");
  }

  const gmailConnected = channel?.gmailStatus === "connected";
  const gmailSelected = channel?.gmailSelected === true || gmailConnected;
  const platform = channel?.communicationPlatform ?? "ordinary_email";
  const setupComplete =
    platform === "civil_communicator"
      ? channel?.civilCommunicatorSetupComplete === true
      : gmailConnected || Boolean(channel?.ingestEmail);
  const connectionTone = statusTone(channel?.connectionStatus ?? "not_connected");

  return (
    <div className="space-y-4">
      {loadError ? (
        <div className="space-y-2">
          <p className="text-sm text-[#C3442D]">{loadError}</p>
          <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void load()}>
            Retry loading communication channels
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Active Communication Method" icon={<MessageSquare className="h-4 w-4" />}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={setupComplete ? "green" : "amber"}>
              {setupComplete ? "Setup complete" : "Action required"}
            </Badge>
            <Badge tone={connectionTone}>{statusLabel(channel?.connectionStatus ?? "not_connected")}</Badge>
          </div>
          <p className="text-sm text-foreground">
            Platform:{" "}
            {platform === "civil_communicator"
              ? "Civil Communicator"
              : platform === "direct_myvow"
                ? "Direct MyVow messaging"
                : "Ordinary email"}
          </p>
          <p className="text-sm text-foreground">
            Transport: {gmailConnected ? "Connected Gmail" : channel?.ingestEmail ? "Current case ingest email" : "Not connected"}
          </p>
          <p className="text-sm text-foreground">
            Active communication email: {channel?.connectedEmail ?? "No external communication address is active."}
          </p>
        </Card>

        <Card title="Connected Gmail" icon={<Mail className="h-4 w-4" />}>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F5EF] text-sm font-semibold text-[#5B7A52]">
              G
            </span>
            <div>
              <p className="text-sm text-foreground">{channel?.gmailAddress ?? "Gmail is not connected."}</p>
              <Badge tone={gmailConnected ? "green" : channel?.gmailStatus === "expired" ? "amber" : "gray"}>
                {gmailConnected ? "Healthy" : channel?.gmailStatus === "expired" ? "Reconnect required" : "Unavailable"}
              </Badge>
            </div>
          </div>
          <p className="text-xs text-foreground-secondary">
            Gmail synchronizes automatically about every fifteen minutes, including when you are signed out.
          </p>
          <p className="text-xs text-foreground-secondary">
            Last successful synchronization: {channel?.lastSuccessfulSyncAt ?? "None yet"}
          </p>
          {channel?.lastError ? <p className="text-xs text-[#C3442D]">{channel.lastError}</p> : null}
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
          <button type="button" className="text-xs text-[#5B7A52] hover:underline" onClick={() => setSyncOpen((open) => !open)}>
            {syncOpen ? "Hide synchronization details" : "Synchronization details"}
          </button>
          {syncOpen ? (
            <p className="text-xs text-foreground-secondary">
              Scheduled synchronization uses the stored Gmail connection, so it can run while you are signed out.
              Temporary Gmail errors are retried. Overlapping jobs are skipped. Google Testing-mode refresh tokens
              expire after 7 days and require reconnection. Gmail Pub/Sub remains the planned commercial-scale path.
            </p>
          ) : null}
        </Card>

        <Card title="Co-parent Communication" icon={<Shield className="h-4 w-4" />}>
          <CoparentManagement compact />
          <p className="text-xs text-foreground-secondary">
            {(channel?.coparentEmails ?? []).length > 0
              ? `Communication addresses on file: ${(channel?.coparentEmails ?? []).join(", ")}`
              : "A personal co-parent email is not required when Civil Communicator is the exclusive platform."}
          </p>
          <p className="text-xs text-foreground-secondary">
            Direct MyVow messaging remains available in the app. It is separate from the external communication platform.
          </p>
          <div className="flex flex-wrap gap-2">
            {(["ordinary_email", "civil_communicator"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={`rounded-full border px-3 py-1 text-xs ${
                  platform === option
                    ? "border-[#7C8B6E] bg-[#F2F5EF] text-[#5B7A52]"
                    : "border-[#E8E4DC] bg-white text-foreground"
                }`}
                onClick={() => void savePlatform(option)}
              >
                {option === "civil_communicator" ? "Civil Communicator" : "Ordinary email"}
              </button>
            ))}
          </div>
          {platform === "civil_communicator" ? (
            <>
              <Badge tone={channel?.civilCommunicatorSetupComplete ? "green" : "amber"}>
                {channel?.civilCommunicatorSetupComplete ? "Civil Communicator ready" : "Civil Communicator setup incomplete"}
              </Badge>
              <p className="text-xs text-foreground-secondary">
                Civil Communicator is the review platform. Connected Gmail is only the transport. The Civil Communicator
                routing address is not the co-parent&apos;s personal email.
              </p>
              <Label className="text-xs text-foreground-secondary">Registered communication email</Label>
              <div className="flex gap-2">
                <input
                  value={registeredEmail}
                  onChange={(event) => setRegisteredEmail(event.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
                />
                <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void savePlatform("civil_communicator")}>
                  Save
                </Button>
              </div>
              <p className="text-xs text-foreground-secondary">
                Routing address: {channel?.civilCommunicatorReplyAddress ?? "response@cc-messaging.com"}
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
                  placeholder="Confirmed Civil Communicator sender"
                  className="flex h-9 w-full max-w-xs rounded-md border border-input bg-background px-2 py-1 text-sm"
                />
                <Button size="sm" variant="outline" className="rounded-full h-8 text-xs" onClick={() => void addSender()}>
                  Add sender
                </Button>
              </div>
              <button type="button" className="text-xs text-[#5B7A52] hover:underline" onClick={() => setHelpOpen((open) => !open)}>
                {helpOpen ? "Hide setup help" : "Setup help"}
              </button>
              {helpOpen ? (
                <div className="space-y-1 text-xs text-foreground-secondary">
                  <p>1. Connect the Gmail address registered with Civil Communicator.</p>
                  <p>2. Save that same address as the registered communication email.</p>
                  <p>3. Confirmed Civil Communicator senders are response@cc-messaging.com and no-reply@cc-messaging.com. Classification uses the email content, not the sender alone. This does not change your registration.</p>
                  <p>4. Email replies can go to the documented routing address. New subjects must include a recognized subcategory.</p>
                  <p>5. Attachments must be uploaded in the Civil Communicator Shared Library. Email attachments are not supported.</p>
                  <p>6. Communications are limited to 1,000 characters. MyVow will not split or truncate approved wording.</p>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-foreground-secondary">
              Ordinary email and direct MyVow messaging send to the co-parent address on file.
            </p>
          )}
        </Card>

        <Card title="Email Preferences" icon={<CheckCircle2 className="h-4 w-4" />}>
          <p className="text-sm text-foreground">Login email: {channel?.loginEmail ?? "Not recorded"}</p>
          <p className="text-sm text-foreground">Notification email: {channel?.notificationEmail ?? "Not recorded"}</p>
          <div className="flex items-center gap-2">
            <p className="text-sm text-foreground">
              Document forwarding address: {channel?.documentForwardingAddress ?? "Not recorded"}
            </p>
            {channel?.documentForwardingAddress ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-[#5B7A52] hover:underline"
                onClick={() => void copyAddress(channel.documentForwardingAddress)}
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            ) : null}
          </div>
          <p className="text-xs text-foreground-secondary">
            These addresses stay separate from the active communication identity.
          </p>
          <div className="space-y-2 pt-1">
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
          <p className="text-xs text-foreground-secondary">
            Email notices stay neutral and do not include message text. Push notifications will be added with the native apps.
          </p>
          {(channel?.plannedChannels ?? []).map((planned) => (
            <p key={planned.id} className="text-xs text-foreground-secondary">
              {planned.reason}
            </p>
          ))}
        </Card>
      </div>
    </div>
  );
}
