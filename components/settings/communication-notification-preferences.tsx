"use client";

import { useCallback, useEffect, useState } from "react";
import { showErrorToast } from "@/components/ui/toaster";

type NotificationPreferences = {
  incomingCommunications: boolean;
  rejectedOrRevision: boolean;
  parentingMatters: boolean;
  appointmentReminders: boolean;
  outstandingSummaries: boolean;
  connectionFailures: boolean;
};

const PREF_LABELS: { key: keyof NotificationPreferences; label: string }[] = [
  { key: "incomingCommunications", label: "New incoming communications" },
  { key: "rejectedOrRevision", label: "Rejected communications or communications requiring revision" },
  { key: "parentingMatters", label: "Parenting matters requiring attention" },
  { key: "appointmentReminders", label: "Appointment reminders" },
  { key: "outstandingSummaries", label: "Outstanding-item summaries" },
  { key: "connectionFailures", label: "Connection failures and expired authorization" },
];

export function CommunicationNotificationPreferences() {
  const [email, setEmail] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/communication-channels");
    const body = (await res.json().catch(() => ({}))) as {
      notificationEmail?: string | null;
      notificationPreferences?: NotificationPreferences;
    };
    if (!res.ok) return;
    setEmail(body.notificationEmail ?? null);
    setPrefs(body.notificationPreferences ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function savePreference(key: keyof NotificationPreferences, value: boolean) {
    if (!prefs) return;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    const res = await fetch("/api/communication-channels", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationPreferences: next }),
    });
    if (!res.ok) {
      showErrorToast("Notification preferences could not be saved.");
      await load();
    }
  }

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <p className="text-sm text-foreground">Notification email: {email ?? "Not recorded"}</p>
      <div className="space-y-2">
        {PREF_LABELS.map((item) => (
          <label key={item.key} className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={prefs?.[item.key] ?? item.key !== "outstandingSummaries"}
              onChange={(event) => void savePreference(item.key, event.target.checked)}
              className="rounded border-input"
            />
            {item.label}
          </label>
        ))}
      </div>
      <p className="text-xs text-foreground-secondary">
        Email notices stay neutral and do not include message text.
      </p>
    </div>
  );
}
