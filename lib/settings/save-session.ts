import { communicationHoursWindowLabel, parseClockMinutes } from "@/lib/communication/hours";

export const DEVICE_NOTIFICATION_STORAGE_KEY = "myvow.settings.device-notifications";

export type DeviceNotificationSettings = {
  pushNotifications: boolean;
  notificationFrequency: "immediate" | "daily";
};

export const DEFAULT_DEVICE_NOTIFICATIONS: DeviceNotificationSettings = {
  pushNotifications: false,
  notificationFrequency: "immediate",
};

export function communicationHoursDraftError(input: {
  enabled: boolean;
  start: string | null | undefined;
  end: string | null | undefined;
}): string | null {
  if (!input.enabled) return null;
  if (parseClockMinutes(input.start) == null || parseClockMinutes(input.end) == null) {
    return "Enter both a start time and an end time.";
  }
  return null;
}

export function communicationHoursDraftLabel(input: {
  enabled: boolean;
  start: string | null | undefined;
  end: string | null | undefined;
}): string | null {
  if (!input.enabled || communicationHoursDraftError(input)) return null;
  return communicationHoursWindowLabel(input.start, input.end);
}

export function readDeviceNotificationSettings(raw: string | null): DeviceNotificationSettings {
  if (!raw) return { ...DEFAULT_DEVICE_NOTIFICATIONS };
  try {
    const parsed = JSON.parse(raw) as Partial<DeviceNotificationSettings>;
    return {
      pushNotifications: parsed.pushNotifications === true,
      notificationFrequency: parsed.notificationFrequency === "daily" ? "daily" : "immediate",
    };
  } catch {
    return { ...DEFAULT_DEVICE_NOTIFICATIONS };
  }
}

export function sameSettingsValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
