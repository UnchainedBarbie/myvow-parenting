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
