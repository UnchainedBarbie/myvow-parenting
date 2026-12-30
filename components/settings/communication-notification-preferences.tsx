"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import {
  SettingsCheckbox,
  SettingsRow,
  SettingsSubsection,
} from "@/components/settings/settings-ui";
import { useSettingsSaveSection } from "@/components/settings/settings-save";
import { sameSettingsValue } from "@/lib/settings/save-session";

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
  const [saved, setSaved] = useState<NotificationPreferences | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/communication-channels");
    const body = (await res.json().catch(() => ({}))) as {
      notificationEmail?: string | null;
      notificationPreferences?: NotificationPreferences;
    };
    if (!res.ok) return;
    setEmail(body.notificationEmail ?? null);
    setSaved(body.notificationPreferences ?? null);
    setPrefs(body.notificationPreferences ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useSettingsSaveSection({
    id: "email-notices",
    dirty: Boolean(saved && prefs && !sameSettingsValue(saved, prefs)),
    valid: true,
    save: async () => {
      if (!prefs) return;
      const res = await fetch("/api/communication-channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationPreferences: prefs }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        notificationPreferences?: NotificationPreferences;
      };
      if (!res.ok) throw new Error(body.error ?? "Notification preferences could not be saved.");
      const confirmed = body.notificationPreferences ?? prefs;
      if (!sameSettingsValue(confirmed, prefs)) {
        throw new Error("Notification preferences could not be confirmed.");
      }
      setSaved(confirmed);
      setPrefs(confirmed);
    },
    discard: () => {
      if (saved) setPrefs(saved);
    },
  });

  return (
    <SettingsSubsection
      icon={Mail}
      title="Email notices"
      description="Email notices stay neutral and do not include message text."
    >
      <div className="space-y-3">
        <SettingsRow label="Notification email" value={email ?? "Not recorded"} />
        {PREF_LABELS.map((item) => (
          <SettingsCheckbox
            key={item.key}
            id={`notification-${item.key}`}
            checked={prefs?.[item.key] ?? item.key !== "outstandingSummaries"}
            onChange={(checked) => setPrefs((current) => (current ? { ...current, [item.key]: checked } : current))}
            label={item.label}
          />
        ))}
      </div>
    </SettingsSubsection>
  );
}
