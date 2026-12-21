import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";

type Admin = ReturnType<typeof getServiceRoleClient>;

const LOCK_MS = 6 * 60 * 1000;

export async function acquireGmailSyncLock(
  admin: Admin,
  connectionId: string,
  owner: string,
  now = Date.now()
): Promise<{ acquired: boolean; missing?: boolean }> {
  const lockedUntil = new Date(now + LOCK_MS).toISOString();
  const inserted = await admin.from("gmail_sync_locks").insert({
    connection_id: connectionId,
    owner,
    locked_until: lockedUntil,
    updated_at: new Date(now).toISOString(),
  });
  if (!inserted.error) return { acquired: true };
  if (isMissingRelation(inserted.error)) return { acquired: true, missing: true };
  if (inserted.error.code !== "23505" && !/duplicate key/i.test(inserted.error.message)) {
    throw new Error(inserted.error.message);
  }

  const existing = await admin
    .from("gmail_sync_locks")
    .select("owner, locked_until")
    .eq("connection_id", connectionId)
    .maybeSingle();
  const until = Date.parse(String((existing.data as { locked_until?: string } | null)?.locked_until ?? ""));
  if (Number.isFinite(until) && until > now) return { acquired: false };

  const stolen = await admin
    .from("gmail_sync_locks")
    .update({
      owner,
      locked_until: lockedUntil,
      updated_at: new Date(now).toISOString(),
    })
    .eq("connection_id", connectionId)
    .lt("locked_until", new Date(now).toISOString())
    .select("connection_id")
    .maybeSingle();
  return { acquired: Boolean(stolen.data) };
}

export async function releaseGmailSyncLock(admin: Admin, connectionId: string, owner: string): Promise<void> {
  await admin.from("gmail_sync_locks").delete().eq("connection_id", connectionId).eq("owner", owner);
}
