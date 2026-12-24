import { NextRequest, NextResponse } from "next/server";
import { getServiceRoleClient } from "@/lib/supabase/server";
import { cronRequestAuthorized } from "@/lib/gmail/cron-auth";
import { syncConnectedGmailAccounts } from "@/lib/gmail/background-sync";
import { runCommunicationMaintenance } from "@/lib/communication/maintenance";

export const runtime = "nodejs";
export const maxDuration = 300;

async function run(request: NextRequest) {
  if (!cronRequestAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const admin = getServiceRoleClient();
    let summary: Awaited<ReturnType<typeof syncConnectedGmailAccounts>> | { error: string } = {
      connections: 0,
      synced: 0,
      skipped: 0,
      expired: 0,
      failed: 0,
      results: [],
    };
    try {
      summary = await syncConnectedGmailAccounts(admin);
    } catch (syncError) {
      summary = {
        error: syncError instanceof Error ? syncError.message : "Gmail background sync failed.",
      };
    }
    const maintenance = await runCommunicationMaintenance(admin);
    return NextResponse.json({ ok: true, ...summary, maintenance });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Gmail background sync failed." },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
