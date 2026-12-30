import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { normalizeTimeZone } from "@/lib/communication/hours";
import { readCompleteCommunicationHours } from "@/lib/settings/communication-hours-save";

const BOOLEAN_FIELDS = [
  "proactive_sage_enabled",
  "proactive_sage_incoming_enabled",
  "proactive_sage_drafts_enabled",
  "structured_pause_enabled",
  "cool_off_enabled",
  "sage_message_review",
  "vow_references",
  "send_read_receipts",
  "delivery_window_enabled",
] as const;

const FIELDS = [...BOOLEAN_FIELDS, "default_pause_duration", "delivery_start_time", "delivery_end_time", "sending_delay_minutes"] as const;
const SENDING_DELAYS = new Set([0, 5, 15, 30, 60]);
const DEFAULT_PAUSE_VALUES = new Set(["30min", "2hours", "until_tomorrow"]);

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();
    const { data: row } = await admin
      .from("user_settings")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    const defaults = {
      proactive_sage_enabled: true,
      proactive_sage_incoming_enabled: true,
      proactive_sage_drafts_enabled: true,
      structured_pause_enabled: true,
      cool_off_enabled: true,
      sage_message_review: true,
      vow_references: true,
      default_pause_duration: "2hours" as const,
      send_read_receipts: false,
      delivery_window_enabled: false,
      delivery_start_time: null as string | null,
      delivery_end_time: null as string | null,
      sending_delay_minutes: 0,
    };

    if (row) {
      return NextResponse.json({
        ...defaults,
        proactive_sage_enabled: row.proactive_sage_enabled ?? true,
        proactive_sage_incoming_enabled: row.proactive_sage_incoming_enabled ?? true,
        proactive_sage_drafts_enabled: row.proactive_sage_drafts_enabled ?? true,
        structured_pause_enabled: row.structured_pause_enabled ?? true,
        cool_off_enabled: row.cool_off_enabled ?? true,
        sage_message_review: row.sage_message_review ?? true,
        vow_references: row.vow_references ?? true,
        default_pause_duration: DEFAULT_PAUSE_VALUES.has(row.default_pause_duration as string) ? row.default_pause_duration : "2hours",
        send_read_receipts: row.send_read_receipts ?? false,
        delivery_window_enabled: row.delivery_window_enabled ?? false,
        delivery_start_time: (row.delivery_start_time as string | null) ?? null,
        delivery_end_time: (row.delivery_end_time as string | null) ?? null,
        sending_delay_minutes: SENDING_DELAYS.has(Number(row.sending_delay_minutes)) ? Number(row.sending_delay_minutes) : 0,
      });
    }

    return NextResponse.json(defaults);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load settings" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const admin = getServiceRoleClient();

    const { data: existing } = await admin
      .from("user_settings")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    const updates: Record<string, boolean | string | number> = {};
    for (const field of BOOLEAN_FIELDS) {
      if (typeof body[field] === "boolean") {
        updates[field] = body[field];
      }
    }
    if (typeof body.default_pause_duration === "string" && DEFAULT_PAUSE_VALUES.has(body.default_pause_duration)) {
      updates.default_pause_duration = body.default_pause_duration;
    }
    if (SENDING_DELAYS.has(Number(body.sending_delay_minutes))) {
      updates.sending_delay_minutes = Number(body.sending_delay_minutes);
    }

    const hours = readCompleteCommunicationHours(body as Record<string, unknown>);
    if (hours.status === "invalid") {
      return NextResponse.json({ error: hours.error }, { status: 400 });
    }
    if (hours.status === "complete") {
      updates.delivery_window_enabled = hours.hours.delivery_window_enabled;
      updates.delivery_start_time = hours.hours.delivery_start_time;
      updates.delivery_end_time = hours.hours.delivery_end_time;
    }

    const timezoneRequested = typeof body.timezone === "string" && Boolean(body.timezone.trim());
    if (Object.keys(updates).length === 0 && !timezoneRequested) {
      return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
    }

    const previous = (existing ?? {}) as Record<string, unknown>;
    for (const [field, newVal] of Object.entries(updates)) {
      const oldVal = previous[field];
      if (oldVal === newVal) continue;
      await admin.from("edit_history").insert({
        user_id: user.id,
        scope: "global",
        conversation_id: null,
        field,
        old_value: oldVal != null ? oldVal : null,
        new_value: newVal,
      });
    }

    let updated = existing;
    if (Object.keys(updates).length > 0) {
      const saved = await admin
        .from("user_settings")
        .upsert(
          {
            user_id: user.id,
            ...updates,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        )
        .select()
        .single();
      if (saved.error) return NextResponse.json({ error: saved.error.message }, { status: 500 });
      updated = saved.data;
    }

    let savedTimezone: string | null = null;
    if (timezoneRequested) {
      savedTimezone = normalizeTimeZone(body.timezone);
      const { error: timezoneError } = await admin.from("users").update({ timezone: savedTimezone }).eq("id", user.id);
      if (timezoneError) return NextResponse.json({ error: timezoneError.message }, { status: 500 });
    }

    if (hours.status === "complete" || savedTimezone) {
      const { data: persisted } = await admin
        .from("user_settings")
        .select("delivery_window_enabled, delivery_start_time, delivery_end_time")
        .eq("user_id", user.id)
        .maybeSingle();
      if (hours.status === "complete") {
        const row = (persisted ?? updated ?? {}) as Record<string, unknown>;
        if (
          row.delivery_window_enabled !== hours.hours.delivery_window_enabled ||
          String(row.delivery_start_time ?? "").slice(0, 5) !== hours.hours.delivery_start_time.slice(0, 5) ||
          String(row.delivery_end_time ?? "").slice(0, 5) !== hours.hours.delivery_end_time.slice(0, 5)
        ) {
          return NextResponse.json({ error: "Communication hours could not be confirmed." }, { status: 500 });
        }
      }
      const { releaseHeldNotificationsForUser } = await import("@/lib/communication/notification-hold");
      await releaseHeldNotificationsForUser(admin, user.id);
    }

    const source = (updated ?? existing ?? {}) as Record<string, unknown>;
    const out = {
      proactive_sage_enabled: source.proactive_sage_enabled ?? true,
      proactive_sage_incoming_enabled: source.proactive_sage_incoming_enabled ?? true,
      proactive_sage_drafts_enabled: source.proactive_sage_drafts_enabled ?? true,
      structured_pause_enabled: source.structured_pause_enabled ?? true,
      cool_off_enabled: source.cool_off_enabled ?? true,
      sage_message_review: source.sage_message_review ?? true,
      vow_references: source.vow_references ?? true,
      default_pause_duration: DEFAULT_PAUSE_VALUES.has(source.default_pause_duration as string) ? source.default_pause_duration : "2hours",
      send_read_receipts: source.send_read_receipts ?? false,
      delivery_window_enabled: source.delivery_window_enabled ?? false,
      delivery_start_time: (source.delivery_start_time as string | null) ?? null,
      delivery_end_time: (source.delivery_end_time as string | null) ?? null,
      sending_delay_minutes: SENDING_DELAYS.has(Number(source.sending_delay_minutes)) ? Number(source.sending_delay_minutes) : 0,
      ...(savedTimezone ? { timezone: savedTimezone } : {}),
    };
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update settings" },
      { status: 500 }
    );
  }
}
