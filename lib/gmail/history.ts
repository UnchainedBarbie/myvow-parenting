import { gmailGet, isGmailHistoryExpired } from "@/lib/gmail/api";

export type GmailMessageRef = { id: string; threadId: string };

type HistoryList = {
  history?: {
    messagesAdded?: { message?: { id?: string; threadId?: string } }[];
  }[];
  nextPageToken?: string;
  historyId?: string;
};

type Profile = { historyId?: string };

export function historyMessageRefs(
  history: HistoryList["history"]
): GmailMessageRef[] {
  const refs: GmailMessageRef[] = [];
  const seen = new Set<string>();
  for (const record of history ?? []) {
    for (const added of record.messagesAdded ?? []) {
      const id = (added.message?.id ?? "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      refs.push({ id, threadId: (added.message?.threadId ?? "").trim() });
    }
  }
  return refs;
}

export async function loadMailboxHistoryId(accessToken: string): Promise<string | null> {
  const profile = await gmailGet<Profile>(accessToken, "profile");
  const historyId = (profile.historyId ?? "").trim();
  return historyId || null;
}

export async function listHistoryMessageRefs(
  accessToken: string,
  startHistoryId: string
): Promise<{ refs: GmailMessageRef[]; historyId: string | null; expired: boolean }> {
  const refs: GmailMessageRef[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  let historyId: string | null = null;
  try {
    do {
      const params = new URLSearchParams({
        startHistoryId,
        historyTypes: "messageAdded",
        maxResults: "100",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const page = await gmailGet<HistoryList>(accessToken, `history?${params.toString()}`);
      historyId = (page.historyId ?? "").trim() || historyId;
      for (const ref of historyMessageRefs(page.history)) {
        if (seen.has(ref.id)) continue;
        seen.add(ref.id);
        refs.push(ref);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { refs, historyId, expired: false };
  } catch (error) {
    if (isGmailHistoryExpired(error)) return { refs: [], historyId: null, expired: true };
    throw error;
  }
}
