export const SENDING_DELAY_OPTIONS = [0, 5, 15, 30, 60] as const;
export const COOL_OFF_HOUR_OPTIONS = [1, 4, 12, 24, 48] as const;
export type SendingDelayMinutes = (typeof SENDING_DELAY_OPTIONS)[number];

export const SCHEDULED_SEND_TIMING_NOTE =
  "The time shown after approval is the earliest send time. During the pilot, MyVow checks for due messages about every 15 minutes, and a check can start up to 15 minutes later. A delayed message may therefore send after the selected delay.";

export function parseSendingDelayMinutes(value: unknown): SendingDelayMinutes {
  const numeric = typeof value === "number" ? value : Number(value);
  return (SENDING_DELAY_OPTIONS as readonly number[]).includes(numeric) ? (numeric as SendingDelayMinutes) : 0;
}

export function sendingDelayLabel(minutes: number): string {
  if (minutes === 5) return "5 minutes";
  if (minutes === 15) return "15 minutes";
  if (minutes === 30) return "30 minutes";
  if (minutes === 60) return "1 hour";
  return "Immediately after approval";
}

export function scheduledSendAt(now: Date, minutes: number): Date {
  return new Date(now.getTime() + parseSendingDelayMinutes(minutes) * 60_000);
}
