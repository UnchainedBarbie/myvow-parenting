import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import {
  civilCommunicatorSetupComplete,
  deriveActiveChannels,
  deriveConnectionStatus,
  plannedChannels,
  workingChannelLabel,
  type NotificationPreferences,
} from "@/lib/communication/channels";
import {
  loadCommunicationPlatform,
  loadNotificationPreferences,
  loadPreferredOutboundChannel,
  saveCommunicationPlatform,
  saveNotificationPreferences,
  savePreferredOutboundChannel,
} from "@/lib/communication/preferences";
import type { CommunicationPlatform } from "@/lib/civil-communicator/outbound";
import { CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";
import { loadGmailConnection } from "@/lib/gmail/connection";
import { gmailOAuthConfigured } from "@/lib/gmail/oauth";
import { isMissingRelation } from "@/lib/record/record-categories";
import { loadActiveCoparentIdentity } from "@/lib/cases/coparent-identity";
import { presentCivilCommunicatorSenders } from "@/lib/communication/channel-ui";

async function coparentCommunicationEmails(
  admin: Parameters<typeof loadGmailConnection>[0],
  caseId: string,
  viewerId: string
): Promise<string[]> {
  const { member, identity } = await loadActiveCoparentIdentity(admin, caseId, viewerId);
  const memberId = (member?.id ?? "").trim();
  const registered = memberId
    ? (
        await admin
          .from("case_member_emails")
          .select("email")
          .eq("case_id", caseId)
          .eq("case_member_id", memberId)
      ).data
    : [];
  const emails = new Set<string>();
  for (const row of (registered ?? []) as { email?: string | null }[]) {
    const email = (row.email ?? "").trim().toLowerCase();
    if (email) emails.add(email);
  }
  for (const value of [identity?.externalEmail, member?.external_email, member?.invited_email]) {
    const email = (value ?? "").trim().toLowerCase();
    if (email) emails.add(email);
  }
  return [...emails];
}

async function coparentDisplayName(
  admin: Parameters<typeof loadGmailConnection>[0],
  caseId: string,
  viewerId: string
): Promise<string | null> {
  const { identity } = await loadActiveCoparentIdentity(admin, caseId, viewerId);
  return (identity?.displayName ?? "").trim() || null;
}

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const [connection, prefs, preferredChannel, platform, caseRow, userRow, senders] = await Promise.all([
    loadGmailConnection(auth.admin, auth.userId, auth.caseId),
    loadNotificationPreferences(auth.admin, auth.userId, auth.caseId),
    loadPreferredOutboundChannel(auth.admin, auth.userId, auth.caseId),
    loadCommunicationPlatform(auth.admin, auth.userId, auth.caseId),
    auth.admin.from("cases").select("ingest_email").eq("id", auth.caseId).maybeSingle(),
    auth.admin.from("users").select("email").eq("id", auth.userId).maybeSingle(),
    auth.admin.from("civil_communicator_senders").select("id, email").eq("case_id", auth.caseId),
  ]);

  const migrationRequired =
    Boolean(connection && "missing" in connection) || prefs.migrationRequired;
  const gmail = connection && !("missing" in connection) ? connection : null;
  const gmailConnected = gmail?.status === "connected";
  const gmailSelected =
    preferredChannel === "connected_gmail" ||
    (preferredChannel !== "existing_ingest" && Boolean(gmail));
  const ingestEmail = ((caseRow.data as { ingest_email?: string | null } | null)?.ingest_email ?? "").trim() || null;
  const loginEmail = ((userRow.data as { email?: string | null } | null)?.email ?? "").trim() || null;
  const storedSenders = senders.error && isMissingRelation(senders.error)
    ? []
    : ((senders.data ?? []) as { id: string; email: string }[]);
  const civilSenders = presentCivilCommunicatorSenders(storedSenders);
  const lastSyncAt = gmail?.last_sync_at ?? null;
  const lastError = gmail?.last_error ?? null;
  const activeChannels = deriveActiveChannels({
    gmailConnected: gmailConnected || gmailSelected,
    ingestEmail,
  });

  return NextResponse.json({
    configured: gmailOAuthConfigured(),
    migrationRequired,
    activeChannels,
    activeChannelLabels: activeChannels.map(workingChannelLabel),
    connectedEmail: gmailConnected ? gmail?.gmail_address ?? null : ingestEmail,
    connectionStatus: deriveConnectionStatus({
      migrationRequired,
      gmailStatus: gmail?.status ?? null,
      lastError,
    }),
    lastSuccessfulSyncAt: lastSyncAt,
    lastError,
    gmailAddress: gmail?.gmail_address ?? null,
    gmailStatus: gmail?.status ?? "disconnected",
    gmailSelected,
    ingestEmail,
    loginEmail,
    notificationEmail: loginEmail,
    coparentEmails: await coparentCommunicationEmails(auth.admin, auth.caseId, auth.userId),
    coparentName: await coparentDisplayName(auth.admin, auth.caseId, auth.userId),
    civilCommunicatorSenders: civilSenders,
    communicationPlatform: platform.platform,
    registeredCommunicationEmail: platform.registeredEmail,
    civilCommunicatorReplyAddress: platform.civilReplyAddress || CIVIL_COMMUNICATOR_REPLY_EMAIL,
    documentForwardingAddress: ingestEmail,
    civilCommunicatorSetupComplete: civilCommunicatorSetupComplete({
      confirmedSenderCount: civilSenders.length,
      gmailConnected,
      lastSuccessfulSyncAt: lastSyncAt,
      platformSelected: platform.platform === "civil_communicator",
      registeredEmail: platform.registeredEmail,
      gmailAddress: gmail?.gmail_address ?? null,
    }),
    historicalImportSupported: false,
    pushNotificationsSupported: false,
    plannedChannels: plannedChannels(),
    notificationPreferences: prefs.preferences,
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as {
    notificationPreferences?: Partial<NotificationPreferences>;
    changeChannel?: "existing_ingest";
    communicationPlatform?: CommunicationPlatform;
    registeredCommunicationEmail?: string | null;
    civilCommunicatorReplyAddress?: string | null;
  };

  if (body.changeChannel === "existing_ingest") {
    const connection = await loadGmailConnection(auth.admin, auth.userId, auth.caseId);
    if (connection && !("missing" in connection) && connection.status !== "disconnected") {
      await auth.admin
        .from("gmail_connections")
        .update({
          status: "disconnected",
          encrypted_refresh_token: "disconnected",
          updated_at: new Date().toISOString(),
        })
        .eq("id", connection.id);
    }
    await savePreferredOutboundChannel(auth.admin, auth.userId, auth.caseId, "existing_ingest");
  }

  if (
    body.communicationPlatform === "ordinary_email" ||
    body.communicationPlatform === "civil_communicator" ||
    body.communicationPlatform === "direct_myvow" ||
    body.registeredCommunicationEmail !== undefined
  ) {
    const current = await loadCommunicationPlatform(auth.admin, auth.userId, auth.caseId);
    const saved = await saveCommunicationPlatform(auth.admin, auth.userId, auth.caseId, {
      platform:
        body.communicationPlatform === "ordinary_email" ||
        body.communicationPlatform === "civil_communicator" ||
        body.communicationPlatform === "direct_myvow"
          ? body.communicationPlatform
          : current.platform,
      registeredEmail:
        body.registeredCommunicationEmail !== undefined
          ? body.registeredCommunicationEmail
          : current.registeredEmail,
      civilReplyAddress: body.civilCommunicatorReplyAddress ?? current.civilReplyAddress,
    });
    if ("migrationRequired" in saved) {
      return NextResponse.json(
        { error: "Apply the Civil Communicator platform migration first." },
        { status: 503 }
      );
    }
    if ("error" in saved) return NextResponse.json({ error: saved.error }, { status: 500 });
  }

  if (body.notificationPreferences) {
    const current = await loadNotificationPreferences(auth.admin, auth.userId, auth.caseId);
    const next: NotificationPreferences = {
      ...current.preferences,
      ...body.notificationPreferences,
    };
    const saved = await saveNotificationPreferences(auth.admin, auth.userId, auth.caseId, next);
    if ("migrationRequired" in saved) {
      return NextResponse.json(
        { error: "Apply the communication channel settings migration first." },
        { status: 503 }
      );
    }
    if ("error" in saved) return NextResponse.json({ error: saved.error }, { status: 500 });
  }

  return GET();
}
