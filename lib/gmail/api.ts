export class GmailApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GmailApiError";
    this.status = status;
  }
}

export function isGmailHistoryExpired(error: unknown): boolean {
  return error instanceof GmailApiError && error.status === 404;
}

export function isTransientGmailError(error: unknown): boolean {
  if (error instanceof GmailApiError) {
    return error.status === 429 || error.status >= 500;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /timeout|network|fetch failed|ECONNRESET|503|429/i.test(message);
}

async function gmailRequest<T>(accessToken: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) {
    throw new GmailApiError(body.error?.message ?? `Gmail request failed (${response.status}).`, response.status);
  }
  return body;
}

export async function gmailGet<T>(accessToken: string, path: string): Promise<T> {
  return gmailRequest<T>(accessToken, path);
}

export async function gmailPost<T>(accessToken: string, path: string, payload: unknown): Promise<T> {
  return gmailRequest<T>(accessToken, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
