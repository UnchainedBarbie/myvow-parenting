import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@/lib/communication/channels";

type Admin = ReturnType<typeof getServiceRoleClient>;

type PreferenceRow = {
  incoming_communications?: boolean | null;
  rejected_or_revision?: boolean | null;
  parenting_matters?: boolean | null;
  appointment_reminders?: boolean | null;
  outstanding_summaries?: boolean | null;
  connection_failures?: boolean | null;
};

export function preferencesFromRow(row: PreferenceRow | null | undefined): NotificationPreferences {
  return {
    incomingCommunications: row?.incoming_communications ?? true,
    rejectedOrRevision: row?.rejected_or_revision ?? true,
    parentingMatters: row?.parenting_matters ?? true,
    appointmentReminders: row?.appointment_reminders ?? true,
    outstandingSummaries: row?.outstanding_summaries ?? false,
    connectionFailures: row?.connection_failures ?? true,
  };
}

export async function loadNotificationPreferences(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<{ preferences: NotificationPreferences; migrationRequired: boolean }> {
  const { data, error } = await admin
    .from("communication_notification_preferences")
    .select(
      "incoming_communications, rejected_or_revision, parenting_matters, appointment_reminders, outstanding_summaries, connection_failures"
    )
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .maybeSingle();
  if (error) {
    if (isMissingRelation(error)) {
      return { preferences: DEFAULT_NOTIFICATION_PREFERENCES, migrationRequired: true };
    }
    throw new Error(error.message);
  }
  return { preferences: preferencesFromRow(data as PreferenceRow | null), migrationRequired: false };
}

export async function saveNotificationPreferences(
  admin: Admin,
  userId: string,
  caseId: string,
  preferences: NotificationPreferences
): Promise<{ ok: true } | { migrationRequired: true } | { error: string }> {
  const { error } = await admin.from("communication_notification_preferences").upsert(
    {
      user_id: userId,
      case_id: caseId,
      incoming_communications: preferences.incomingCommunications,
      rejected_or_revision: preferences.rejectedOrRevision,
      parenting_matters: preferences.parentingMatters,
      appointment_reminders: preferences.appointmentReminders,
      outstanding_summaries: preferences.outstandingSummaries,
      connection_failures: preferences.connectionFailures,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,case_id" }
  );
  if (error) {
    if (isMissingRelation(error)) return { migrationRequired: true };
    return { error: error.message };
  }
  return { ok: true };
}

export async function loadPreferredOutboundChannel(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<"connected_gmail" | "existing_ingest" | null> {
  const { data, error } = await admin
    .from("communication_notification_preferences")
    .select("preferred_outbound_channel")
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .maybeSingle();
  if (error) {
    if (isMissingRelation(error) || /preferred_outbound_channel/.test(error.message)) return null;
    throw new Error(error.message);
  }
  const value = (data as { preferred_outbound_channel?: string | null } | null)?.preferred_outbound_channel;
  if (value === "connected_gmail" || value === "existing_ingest") return value;
  return null;
}

export async function savePreferredOutboundChannel(
  admin: Admin,
  userId: string,
  caseId: string,
  channel: "connected_gmail" | "existing_ingest"
): Promise<void> {
  const { error } = await admin.from("communication_notification_preferences").upsert(
    {
      user_id: userId,
      case_id: caseId,
      preferred_outbound_channel: channel,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,case_id" }
  );
  if (error && !isMissingRelation(error) && !/preferred_outbound_channel/.test(error.message)) {
    throw new Error(error.message);
  }
}

export async function incomingEmailNoticeEnabled(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<boolean> {
  try {
    const loaded = await loadNotificationPreferences(admin, userId, caseId);
    return loaded.preferences.incomingCommunications;
  } catch {
    return true;
  }
}
