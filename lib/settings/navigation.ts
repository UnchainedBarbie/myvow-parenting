export const SETTINGS_TAB_IDS = [
  "account",
  "family",
  "communication",
  "sage",
  "schedule",
  "notifications",
  "subscription",
] as const;

export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];
export type CommunicationSectionId = "channels" | "preferences";

export function settingsTabFromQuery(tab: string | null | undefined, gmail: string | null | undefined): SettingsTabId {
  if (tab === "privacy") return "account";
  if (tab && (SETTINGS_TAB_IDS as readonly string[]).includes(tab)) return tab as SettingsTabId;
  if (gmail) return "communication";
  return "account";
}

export function communicationSectionFromQuery(section: string | null | undefined): CommunicationSectionId {
  return section === "preferences" ? "preferences" : "channels";
}

export function settingsHref(tab: SettingsTabId, extras?: { section?: CommunicationSectionId; gmail?: string | null }): string {
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (tab === "communication" && extras?.section && extras.section !== "channels") {
    params.set("section", extras.section);
  }
  if (extras?.gmail) params.set("gmail", extras.gmail);
  return `/settings?${params.toString()}`;
}
