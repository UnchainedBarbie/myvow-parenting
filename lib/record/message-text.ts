/** Official records print the complete stored message body, including signatures. */
export function renderRecordBody(original: string | null | undefined): {
  text: string;
  omitted: boolean;
} {
  const raw = (original ?? "").replace(/\r\n/g, "\n");
  if (!raw.trim()) return { text: "[No message body]", omitted: false };
  return { text: raw, omitted: false };
}
