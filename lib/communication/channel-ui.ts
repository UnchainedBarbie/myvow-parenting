import { CIVIL_COMMUNICATOR_SERVICE_ADDRESSES } from "@/lib/civil-communicator/parse";

export type CommunicationPlatform = "ordinary_email" | "civil_communicator" | "direct_myvow";

export type ChannelTabId = "myvow" | "email" | "civil_communicator";

export const CHANNEL_TABS: { id: ChannelTabId; label: string; platform: CommunicationPlatform }[] = [
  { id: "myvow", label: "MyVow", platform: "direct_myvow" },
  { id: "email", label: "Email", platform: "ordinary_email" },
  { id: "civil_communicator", label: "Civil Communicator", platform: "civil_communicator" },
];

export function tabForPlatform(platform: string | null | undefined): ChannelTabId {
  if (platform === "direct_myvow") return "myvow";
  if (platform === "civil_communicator") return "civil_communicator";
  return "email";
}

export function platformForTab(tab: ChannelTabId): CommunicationPlatform {
  return CHANNEL_TABS.find((item) => item.id === tab)?.platform ?? "ordinary_email";
}

export function tabLabel(tab: ChannelTabId): string {
  return CHANNEL_TABS.find((item) => item.id === tab)?.label ?? "Email";
}

/** Browsing a tab never changes the stored communication platform. */
export function platformAfterTabBrowse(
  activePlatform: CommunicationPlatform,
  _selectedTab: ChannelTabId
): CommunicationPlatform {
  return activePlatform;
}

export function activationRequiresConfirmation(
  activePlatform: CommunicationPlatform,
  requestedPlatform: CommunicationPlatform
): boolean {
  return activePlatform !== requestedPlatform;
}

export function formatLocalSyncTime(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "Not yet";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "Not yet";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function sameEmail(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = (left ?? "").trim().toLowerCase();
  const b = (right ?? "").trim().toLowerCase();
  return Boolean(a) && a === b;
}

export function civilCommunicatorReadiness(input: {
  setupComplete: boolean;
  gmailConnected: boolean;
  registeredEmail: string | null;
  senderCount: number;
}): { configuration: string; connection: string } {
  const configuration = input.setupComplete
    ? "Ready"
    : input.registeredEmail && input.senderCount > 0
      ? "Almost ready"
      : "Setup needed";
  const connection = input.gmailConnected
    ? "Reading Civil Communicator mail from Gmail"
    : "Gmail is not connected";
  return { configuration, connection };
}

export function civilCommunicatorStatusSummary(input: {
  setupComplete: boolean;
  gmailConnected: boolean;
  registeredEmail: string | null;
  senderCount: number;
}): string {
  const readiness = civilCommunicatorReadiness(input);
  const checking = input.gmailConnected ? "Checking automatically" : "Automatic checking off";
  return `${readiness.configuration} · ${readiness.connection} · ${checking}`;
}

export function gmailConnectionLabel(status: string | null | undefined): string {
  if (status === "connected") return "Connected";
  if (status === "expired") return "Reconnect needed";
  return "Not connected";
}

export function gmailAccountActionLabel(status: string | null | undefined): string {
  if (status === "connected") return "Change Account";
  if (status === "expired") return "Reconnect Gmail";
  return "Connect Gmail";
}

export function automaticCheckingLabel(gmailConnected: boolean): string {
  return gmailConnected ? "On" : "Off";
}

export function registeredEmailMismatch(
  registeredEmail: string | null | undefined,
  gmailAddress: string | null | undefined
): boolean {
  const registered = (registeredEmail ?? "").trim();
  const gmail = (gmailAddress ?? "").trim();
  if (!registered || !gmail) return false;
  return !sameEmail(registered, gmail);
}

export function isStandardCivilCommunicatorSender(email: string | null | undefined): boolean {
  const value = (email ?? "").trim().toLowerCase();
  return (CIVIL_COMMUNICATOR_SERVICE_ADDRESSES as readonly string[]).includes(value);
}

/** Show the two standard Civil Communicator senders, then any saved custom addresses. */
export function presentCivilCommunicatorSenders(
  stored: { id?: string | null; email?: string | null }[]
): { id: string; email: string; standard: boolean }[] {
  const seen = new Set<string>();
  const rows: { id: string; email: string; standard: boolean }[] = [];
  for (const email of CIVIL_COMMUNICATOR_SERVICE_ADDRESSES) {
    const match = stored.find((row) => (row.email ?? "").trim().toLowerCase() === email);
    rows.push({
      id: (match?.id ?? "").trim() || `default:${email}`,
      email,
      standard: true,
    });
    seen.add(email);
  }
  for (const row of stored) {
    const email = (row.email ?? "").trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    rows.push({
      id: (row.id ?? "").trim() || email,
      email,
      standard: false,
    });
    seen.add(email);
  }
  return rows;
}

export function visibleFieldValue(value: string | null | undefined, fallback = "Not set"): string {
  const text = (value ?? "").trim();
  return text || fallback;
}

export function participationLabel(kind: string | null | undefined, connected: boolean): string {
  if (connected || kind === "registered") return "Uses MyVow";
  if (kind === "external") return "Does not use MyVow";
  return "Not set";
}

export function invitationLabel(status: string | null | undefined): string {
  if (status === "connected") return "Connected in MyVow";
  if (status === "invited") return "Invitation sent";
  if (status === "external") return "No MyVow invitation";
  return "Not invited";
}
