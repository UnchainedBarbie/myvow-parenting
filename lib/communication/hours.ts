/**
 * Private communication hours. These control routine notification timing only.
 * They never decide whether a received communication is stored or reported.
 */

export const DEFAULT_COMMUNICATION_TIMEZONE = "America/Denver";

export type CommunicationHours = {
  enabled: boolean;
  start: string | null;
  end: string | null;
  timeZone: string;
};

export function normalizeTimeZone(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return DEFAULT_COMMUNICATION_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(new Date());
    return trimmed;
  } catch {
    return DEFAULT_COMMUNICATION_TIMEZONE;
  }
}

export function parseClockMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec((value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function zonedClockMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizeTimeZone(timeZone),
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

export function isWithinCommunicationHours(now: Date, hours: CommunicationHours): boolean {
  if (!hours.enabled) return true;
  const start = parseClockMinutes(hours.start);
  const end = parseClockMinutes(hours.end);
  if (start == null || end == null) return true;
  if (start === end) return true;
  const current = zonedClockMinutes(now, hours.timeZone);
  if (end > start) return current >= start && current < end;
  return current >= start || current < end;
}

function zonedDateParts(now: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizeTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value ?? "1970"),
    month: Number(parts.find((part) => part.type === "month")?.value ?? "1"),
    day: Number(parts.find((part) => part.type === "day")?.value ?? "1"),
  };
}

/** Convert a civil clock time in the parent's zone to a UTC Date, including DST offsets. */
export function zonedCivilTimeToUtc(
  year: number,
  month: number,
  day: number,
  minutes: number,
  timeZone: string
): Date {
  const zone = normalizeTimeZone(timeZone);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = new Date(utcGuess);
  const shown = zonedClockMinutes(first, zone);
  const shownDate = zonedDateParts(first, zone);
  const dayDelta =
    Date.UTC(shownDate.year, shownDate.month - 1, shownDate.day) - Date.UTC(year, month - 1, day);
  const minuteDelta = shown - minutes + Math.round(dayDelta / 60000);
  return new Date(utcGuess - minuteDelta * 60000);
}

export function nextCommunicationWindowStart(now: Date, hours: CommunicationHours): Date {
  if (!hours.enabled) return now;
  const start = parseClockMinutes(hours.start);
  const end = parseClockMinutes(hours.end);
  if (start == null || end == null || start === end) return now;
  if (isWithinCommunicationHours(now, hours)) return now;
  const zone = normalizeTimeZone(hours.timeZone);
  const today = zonedDateParts(now, zone);
  const startToday = zonedCivilTimeToUtc(today.year, today.month, today.day, start, zone);
  if (now.getTime() < startToday.getTime()) return startToday;
  const tomorrow = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  return zonedCivilTimeToUtc(
    tomorrow.getUTCFullYear(),
    tomorrow.getUTCMonth() + 1,
    tomorrow.getUTCDate(),
    start,
    zone
  );
}

export function communicationHoursFromSettings(
  settings: {
    delivery_window_enabled?: boolean | null;
    delivery_start_time?: string | null;
    delivery_end_time?: string | null;
  } | null,
  timeZone: string | null | undefined
): CommunicationHours {
  return {
    enabled: settings?.delivery_window_enabled === true,
    start: settings?.delivery_start_time ?? null,
    end: settings?.delivery_end_time ?? null,
    timeZone: normalizeTimeZone(timeZone),
  };
}

export function formatCommunicationClock(value: string | null | undefined): string {
  const minutes = parseClockMinutes(value);
  if (minutes == null) return "";
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${hour24 < 12 ? "AM" : "PM"}`;
}

/** Visible summary of the hours that actually control routine notices. */
export function communicationHoursWindowLabel(
  start: string | null | undefined,
  end: string | null | undefined
): string | null {
  const startMinutes = parseClockMinutes(start);
  const endMinutes = parseClockMinutes(end);
  const startLabel = formatCommunicationClock(start);
  const endLabel = formatCommunicationClock(end);
  if (startMinutes == null || endMinutes == null || !startLabel || !endLabel) return null;
  if (startMinutes === endMinutes) {
    return "The start and end times are the same, so routine notices are allowed at any hour.";
  }
  if (endMinutes > startMinutes) {
    return `Routine notices are allowed from ${startLabel} to ${endLabel}.`;
  }
  return `Routine notices are allowed from ${startLabel} until ${endLabel} the next day. Times before ${endLabel} are still inside this window.`;
}
