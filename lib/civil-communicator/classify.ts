export type CivilCommunicatorStatus =
  | "verification"
  | "submitted"
  | "accepted"
  | "revision"
  | "rejected"
  | "unknown";

export function classifyCivilCommunicatorNotice(input: {
  fromEmail: string | null | undefined;
  subject: string | null | undefined;
  confirmedSenders: string[];
}): { matched: boolean; status: CivilCommunicatorStatus; administrative: boolean } {
  const from = (input.fromEmail ?? "").trim().toLowerCase();
  const confirmed = input.confirmedSenders.map((email) => email.trim().toLowerCase());
  if (!from || !confirmed.includes(from)) {
    return { matched: false, status: "unknown", administrative: false };
  }
  const subject = (input.subject ?? "").toLowerCase();
  if (/verif/.test(subject)) return { matched: true, status: "verification", administrative: true };
  if (/reject/.test(subject)) return { matched: true, status: "rejected", administrative: true };
  if (/revis/.test(subject)) return { matched: true, status: "revision", administrative: true };
  if (/accept|approv/.test(subject)) return { matched: true, status: "accepted", administrative: true };
  if (/submit|pending review|under review/.test(subject)) {
    return { matched: true, status: "submitted", administrative: true };
  }
  return { matched: true, status: "unknown", administrative: false };
}
