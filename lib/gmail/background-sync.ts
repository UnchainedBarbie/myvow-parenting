import type { getServiceRoleClient } from "@/lib/supabase/server";
import { loadGmailConnectionsForSync } from "@/lib/gmail/connection";
import { notifyGmailReconnectRequired } from "@/lib/gmail/notify-reconnect";
import { syncGmailConnectionLocked, type GmailSyncResult } from "@/lib/gmail/sync";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type BackgroundSyncSummary = {
  connections: number;
  synced: number;
  skipped: number;
  expired: number;
  failed: number;
  results: { connectionId: string; result: GmailSyncResult }[];
};

export async function syncConnectedGmailAccounts(admin: Admin): Promise<BackgroundSyncSummary> {
  const connections = await loadGmailConnectionsForSync(admin);
  const summary: BackgroundSyncSummary = {
    connections: connections.length,
    synced: 0,
    skipped: 0,
    expired: 0,
    failed: 0,
    results: [],
  };

  for (const connection of connections) {
    if (connection.status === "expired") {
      summary.expired += 1;
      await notifyGmailReconnectRequired(admin, connection);
      continue;
    }
    const result = await syncGmailConnectionLocked(admin, connection, `cron-${connection.id}-${Date.now()}`);
    summary.results.push({ connectionId: connection.id, result });
    if (result.error === "Gmail synchronization is already running.") {
      summary.skipped += 1;
      continue;
    }
    if (result.error) {
      if (/expired|reconnect/i.test(result.error)) summary.expired += 1;
      else summary.failed += 1;
      continue;
    }
    summary.synced += 1;
  }

  return summary;
}
