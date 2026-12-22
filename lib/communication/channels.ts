export type WorkingChannel =
  | "direct_myvow"
  | "connected_gmail"
  | "existing_ingest";

export type PlannedChannel = "myvow_provided_email";

export type ChannelConnectionStatus =
  | "not_connected"
  | "connected"
  | "expired"
  | "sync_failed"
  | "migration_required";

export type NotificationPreferences = {
  incomingCommunications: boolean;
  rejectedOrRevision: boolean;
  parentingMatters: boolean;
  appointmentReminders: boolean;
  outstandingSummaries: boolean;
  connectionFailures: boolean;
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  incomingCommunications: true,
  rejectedOrRevision: true,
  parentingMatters: true,
  appointmentReminders: true,
  outstandingSummaries: false,
  connectionFailures: true,
};

export function deriveActiveChannels(input: {
  gmailConnected: boolean;
  ingestEmail: string | null;
}): WorkingChannel[] {
  const channels: WorkingChannel[] = ["direct_myvow"];
  if (input.gmailConnected) channels.push("connected_gmail");
  else if ((input.ingestEmail ?? "").trim()) channels.push("existing_ingest");
  return channels;
}

export function deriveConnectionStatus(input: {
  migrationRequired: boolean;
  gmailStatus: string | null;
  lastError: string | null;
}): ChannelConnectionStatus {
  if (input.migrationRequired) return "migration_required";
  if (input.gmailStatus === "expired") return "expired";
  if (input.gmailStatus === "connected" && input.lastError) return "sync_failed";
  if (input.gmailStatus === "connected") return "connected";
  return "not_connected";
}

export function civilCommunicatorSetupComplete(input: {
  confirmedSenderCount: number;
  gmailConnected: boolean;
  lastSuccessfulSyncAt: string | null;
  platformSelected?: boolean;
  registeredEmail?: string | null;
  gmailAddress?: string | null;
}): boolean {
  const registered = (input.registeredEmail ?? "").trim().toLowerCase();
  const gmail = (input.gmailAddress ?? "").trim().toLowerCase();
  const identityMatches = !registered || !gmail || registered === gmail;
  return (
    input.platformSelected !== false &&
    input.confirmedSenderCount > 0 &&
    input.gmailConnected &&
    Boolean(input.lastSuccessfulSyncAt) &&
    Boolean(registered) &&
    identityMatches
  );
}

export function workingChannelLabel(channel: WorkingChannel): string {
  if (channel === "connected_gmail") return "Connected Gmail";
  if (channel === "existing_ingest") return "Current case ingest email";
  return "Direct MyVow messaging";
}

export function plannedChannels(): { id: PlannedChannel; available: false; reason: string }[] {
  return [
    {
      id: "myvow_provided_email",
      available: false,
      reason: "MyVow-provided communication email is not available yet. The customer-facing domain is undecided.",
    },
  ];
}
