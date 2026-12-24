export const URGENT_DISCLAIMER =
  "MyVow is not an emergency response service. If anyone is in danger, contact local emergency services. External email synchronization can delay when a message arrives in MyVow.";

export function parentMarkedUrgent(value: unknown): boolean {
  return value === true;
}

export function urgentNoticeTitle(): string {
  return "Possible urgent message from your co-parent";
}

export function looksPotentiallyUrgent(text: string | null | undefined): boolean {
  const body = (text ?? "").toLowerCase();
  if (!body.trim()) return false;
  return /\b(emergency|urgent|hospital|ambulance|911|police|can't breathe|cannot breathe|suicid|overdose|missing child|lost child)\b/.test(
    body
  );
}
