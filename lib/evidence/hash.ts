import { createHash } from "node:crypto";

export function sha256Hex(bytes: Buffer | Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isPendingHash(value: string | null | undefined): boolean {
  const hash = (value ?? "").trim().toLowerCase();
  return hash === "" || hash === "pending";
}

export function isSha256Hex(value: string | null | undefined): boolean {
  return /^[0-9a-f]{64}$/.test((value ?? "").trim().toLowerCase());
}

export function evidenceHashMatches(
  bytes: Buffer,
  storedSha256: string | null | undefined
):
  | { matches: true; sha256: string }
  | { matches: false; sha256: string; stored: string }
  | { matches: true; sha256: string; unverified: true } {
  const sha256 = sha256Hex(bytes);
  const stored = (storedSha256 ?? "").trim().toLowerCase();
  if (!isSha256Hex(stored)) return { matches: true, sha256, unverified: true };
  if (sha256 !== stored) return { matches: false, sha256, stored };
  return { matches: true, sha256 };
}
