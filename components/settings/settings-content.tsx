"use client";

import { Suspense, useState, useEffect, useCallback, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bell, CalendarDays, KeyRound, Shield, UserRound } from "lucide-react";
import { showErrorToast } from "@/components/ui/toaster";
import { CommunicationChannels } from "@/components/settings/communication-channels";
import { CommunicationPreferences } from "@/components/settings/communication-preferences";
import { CommunicationNotificationPreferences } from "@/components/settings/communication-notification-preferences";
import { SagePersonalizationSettings } from "@/components/settings/sage-personalization-settings";
import { FamilyManagement } from "@/components/family/family-management";
import { SubscriptionSection } from "@/components/settings/subscription-section";
import { CustodyScheduleSetup } from "@/components/custody/CustodyScheduleSetup";
import { SchoolCalendarSection } from "@/components/profile/school-calendar-section";
import { HolidayCustodySection } from "@/components/profile/holiday-custody-section";
import { SettingsSaveBar, SettingsSaveProvider, useSettingsSave, useSettingsSaveSection } from "@/components/settings/settings-save";
import {
  SETTINGS_MAX_WIDTH,
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsCheckbox,
  SettingsNav,
  SettingsRow,
  SettingsSelect,
  SettingsSubsection,
  SettingsSubsectionStack,
  SettingsTabs,
} from "@/components/settings/settings-ui";
import {
  communicationSectionFromQuery,
  settingsTabFromQuery,
  type CommunicationSectionId,
  type SettingsTabId,
} from "@/lib/settings/navigation";
import {
  DEFAULT_DEVICE_NOTIFICATIONS,
  DEVICE_NOTIFICATION_STORAGE_KEY,
  readDeviceNotificationSettings,
  sameSettingsValue,
  type DeviceNotificationSettings,
} from "@/lib/settings/save-session";

type AppMode = "solo" | "partner" | "coparenting" | "solo_coparenting";
type AiModerationLevel = "off" | "standard" | "high";

type CaseSettings = {
  case_id: string | null;
  app_mode: AppMode;
  mode?: AppMode;
  message_delay_minutes: number;
  ai_moderation_level: AiModerationLevel;
  messaging_window_start: string | null;
  messaging_window_end: string | null;
  quiet_hours_enabled: boolean;
};

type ChildOption = { id: string; first_name: string };

export type SettingsContentProps = {
  profile: { full_name?: string | null; email?: string | null; timezone?: string | null } | null;
  userId?: string | null;
};

function SettingsTabPanel({
  hidden,
  title,
  description,
  children,
}: {
  hidden: boolean;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className={hidden ? "hidden" : "space-y-5"} hidden={hidden} aria-hidden={hidden}>
      <div className="space-y-1">
        <h2 className="font-heading text-[20px] font-semibold leading-7 text-[#2D3436]">{title}</h2>
        {description ? <p className={SETTINGS_SUPPORTING}>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

function defaultTimezone(profileTimezone?: string | null) {
  return (
    profileTimezone?.trim() ||
    (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "America/Denver")
  );
}

export function SettingsContent(props: SettingsContentProps) {
  return (
    <SettingsSaveProvider>
      <SettingsContentInner {...props} />
    </SettingsSaveProvider>
  );
}

function SettingsContentInner({ profile, userId = null }: SettingsContentProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { confirmLeave } = useSettingsSave();
  const tab = settingsTabFromQuery(searchParams.get("tab"), searchParams.get("gmail"));
  const communicationSection = communicationSectionFromQuery(searchParams.get("section"));

  const [caseSettings, setCaseSettings] = useState<CaseSettings | null>(null);
  const [children, setChildren] = useState<ChildOption[]>([]);
  const [appMode, setAppMode] = useState<AppMode>("partner");
  const initialTimezone = defaultTimezone(profile?.timezone);
  const [savedTimezone, setSavedTimezone] = useState(initialTimezone);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [savedDevice, setSavedDevice] = useState<DeviceNotificationSettings>(DEFAULT_DEVICE_NOTIFICATIONS);
  const [device, setDevice] = useState<DeviceNotificationSettings>(DEFAULT_DEVICE_NOTIFICATIONS);

  const replaceQuery = useCallback(
    (nextTab: SettingsTabId, nextSection?: CommunicationSectionId) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", nextTab);
      if (nextTab === "communication") {
        params.set("section", nextSection ?? communicationSection);
      } else {
        params.delete("section");
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [communicationSection, pathname, router, searchParams]
  );

  useEffect(() => {
    const gmail = searchParams.get("gmail");
    const currentTab = searchParams.get("tab");
    if (currentTab === "privacy") {
      replaceQuery("account");
      return;
    }
    if (gmail && !currentTab) {
      replaceQuery("communication", "channels");
    }
  }, [replaceQuery, searchParams]);

  useEffect(() => {
    const next = readDeviceNotificationSettings(
      typeof window === "undefined" ? null : window.localStorage.getItem(DEVICE_NOTIFICATION_STORAGE_KEY)
    );
    setSavedDevice(next);
    setDevice(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/cases/settings");
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (data.case_id) {
          const mode = (data.mode ?? data.app_mode) as AppMode;
          const validMode: AppMode = ["solo", "partner", "coparenting", "solo_coparenting"].includes(mode) ? mode : "partner";
          setCaseSettings({
            case_id: data.case_id,
            app_mode: validMode,
            mode: validMode,
            message_delay_minutes: Number(data.message_delay_minutes) ?? 0,
            ai_moderation_level: (data.ai_moderation_level as AiModerationLevel) ?? "standard",
            messaging_window_start: data.messaging_window_start ?? null,
            messaging_window_end: data.messaging_window_end ?? null,
            quiet_hours_enabled: !!data.quiet_hours_enabled,
          });
          setAppMode(validMode);
        } else {
          setCaseSettings({
            case_id: null,
            app_mode: "partner",
            mode: "partner",
            message_delay_minutes: 0,
            ai_moderation_level: "standard",
            messaging_window_start: null,
            messaging_window_end: null,
            quiet_hours_enabled: false,
          });
        }
      } catch {
        if (!cancelled) {
          setCaseSettings({
            case_id: null,
            app_mode: "partner",
            mode: "partner",
            message_delay_minutes: 0,
            ai_moderation_level: "standard",
            messaging_window_start: null,
            messaging_window_end: null,
            quiet_hours_enabled: false,
          });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!caseSettings?.case_id) {
      setChildren([]);
      return;
    }
    let cancelled = false;
    fetch("/api/children")
      .then((res) => (res.ok ? res.json() : { children: [] }))
      .then((data) => {
        if (cancelled) return;
        const rows = Array.isArray((data as { children?: ChildOption[] }).children)
          ? (data as { children: ChildOption[] }).children
          : [];
        setChildren(rows.map((child) => ({ id: child.id, first_name: child.first_name })));
      })
      .catch(() => {
        if (!cancelled) setChildren([]);
      });
    return () => {
      cancelled = true;
    };
  }, [caseSettings?.case_id]);

  useSettingsSaveSection({
    id: "account-timezone",
    dirty: timezone !== savedTimezone,
    valid: Boolean(timezone.trim()),
    save: async () => {
      const res = await fetch("/api/settings/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; timezone?: string };
      if (!res.ok) throw new Error(body.error ?? "Timezone could not be saved.");
      if (!body.timezone) throw new Error("Timezone could not be confirmed.");
      setSavedTimezone(body.timezone);
      setTimezone(body.timezone);
      router.refresh();
    },
    discard: () => setTimezone(savedTimezone),
  });

  useSettingsSaveSection({
    id: "device-notifications",
    dirty: !sameSettingsValue(device, savedDevice),
    valid: true,
    save: async () => {
      window.localStorage.setItem(DEVICE_NOTIFICATION_STORAGE_KEY, JSON.stringify(device));
      const confirmed = readDeviceNotificationSettings(window.localStorage.getItem(DEVICE_NOTIFICATION_STORAGE_KEY));
      if (!sameSettingsValue(confirmed, device)) {
        throw new Error("Device notification choices could not be confirmed.");
      }
      setSavedDevice(confirmed);
      setDevice(confirmed);
    },
    discard: () => setDevice(savedDevice),
  });

  const hasCase = !!caseSettings?.case_id;
  const showCommunication = hasCase && (appMode === "coparenting" || appMode === "solo_coparenting");
  const showCustodySchedule = hasCase && (appMode === "coparenting" || appMode === "solo_coparenting");

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <SettingsNav value={tab} onChange={(id) => replaceQuery(id as SettingsTabId)} />
      <div className={`${SETTINGS_MAX_WIDTH} min-w-0 flex-1 space-y-4`}>
        <SettingsSaveBar />

        <SettingsTabPanel hidden={tab !== "account"} title="Account" description="Your login, timezone, and account security">
          <SettingsSubsectionStack>
            <SettingsSubsection icon={UserRound} title="Personal information">
              <div className="space-y-3">
                <SettingsRow label="Name" value={profile?.full_name?.trim() || "Not recorded"} />
                <SettingsRow label="Login email" value={profile?.email ?? "Not recorded"} />
                <SettingsRow
                  label="Timezone"
                  info="Used for delivery windows, reports, and calendar events."
                  value={
                    <SettingsSelect value={timezone} onChange={(event) => setTimezone(event.target.value)}>
                      <option value="America/Denver">Mountain (America/Denver)</option>
                      <option value="America/Los_Angeles">Pacific (America/Los_Angeles)</option>
                      <option value="America/Chicago">Central (America/Chicago)</option>
                      <option value="America/New_York">Eastern (America/New_York)</option>
                      <option value={timezone}>Use browser default ({timezone})</option>
                    </SettingsSelect>
                  }
                />
              </div>
            </SettingsSubsection>
            <SettingsSubsection icon={KeyRound} title="Security">
              <SettingsActionButton
                type="button"
                onClick={() => {
                  if (!confirmLeave()) return;
                  router.push("/settings/change-password");
                }}
              >
                Change Password
              </SettingsActionButton>
            </SettingsSubsection>
            <SettingsSubsection
              icon={Shield}
              title="Account management"
              description="Account deletion will permanently remove your data. This flow is not yet enabled."
            >
              <SettingsActionButton
                type="button"
                variant="danger"
                onClick={() => {
                  showErrorToast("Account deletion will permanently remove your data. This flow is not yet enabled.");
                }}
              >
                Delete Account
              </SettingsActionButton>
            </SettingsSubsection>
          </SettingsSubsectionStack>
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "family"} title="Family" description="Co-parent, children, and family access">
          <FamilyManagement />
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "communication"} title="Communication" description="Channels and private communication preferences">
          <div>
            <SettingsTabs
              tabs={[
                { id: "channels", label: "Channels" },
                { id: "preferences", label: "Preferences" },
              ]}
              value={communicationSection}
              onChange={(section) => replaceQuery("communication", section)}
            />
            <div className={communicationSection === "channels" ? "mt-6" : "hidden"} hidden={communicationSection !== "channels"}>
              <CommunicationChannels />
            </div>
            <div className={communicationSection === "preferences" ? "mt-6" : "hidden"} hidden={communicationSection !== "preferences"}>
              <CommunicationPreferences showCommunication={showCommunication} />
            </div>
          </div>
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "sage"} title="Sage" description="Private guidance for your parenting and communication">
          <SagePersonalizationSettings />
        </SettingsTabPanel>

        <SettingsTabPanel
          hidden={tab !== "schedule"}
          title="Parenting Schedule"
          description="Parenting time, school calendars, holidays, and special days"
        >
          {!hasCase ? (
            <p className={SETTINGS_SUPPORTING}>Parenting schedule settings are available after a case is created.</p>
          ) : (
            <SettingsSubsectionStack>
              {showCustodySchedule && caseSettings?.case_id ? (
                <SettingsSubsection icon={CalendarDays} title="Parenting Time" info="Choose the rotation that matches your parenting time.">
                  <CustodyScheduleSetup caseId={caseSettings.case_id} userId={userId ?? undefined} onSave={() => router.refresh()} />
                </SettingsSubsection>
              ) : null}
              <SchoolCalendarSection caseId={caseSettings?.case_id ?? null} children={children} />
              <HolidayCustodySection />
            </SettingsSubsectionStack>
          )}
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "notifications"} title="Notifications" description="How and when MyVow contacts you">
          <SettingsSubsectionStack>
            <SettingsSubsection icon={Bell} title="On this device" info="These choices stay on this device. Notification preferences are device-specific.">
            <div className="space-y-4">
            <SettingsCheckbox
              id="push_notifications"
              checked={device.pushNotifications}
              onChange={(checked) => setDevice((current) => ({ ...current, pushNotifications: checked }))}
              label="Push notifications"
            />
            <SettingsRow
              label="Notification frequency"
              value={
                <SettingsSelect
                  value={device.notificationFrequency}
                  onChange={(event) =>
                    setDevice((current) => ({
                      ...current,
                      notificationFrequency: event.target.value === "daily" ? "daily" : "immediate",
                    }))
                  }
                >
                  <option value="immediate">Immediate</option>
                  <option value="daily">Daily digest</option>
                </SettingsSelect>
              }
            />
            </div>
            </SettingsSubsection>
            <CommunicationNotificationPreferences />
          </SettingsSubsectionStack>
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "subscription"} title="Subscription" description="Your current plan and billing">
          <Suspense fallback={<p className={SETTINGS_SUPPORTING}>Loading subscription…</p>}>
            <SubscriptionSection />
          </Suspense>
        </SettingsTabPanel>
      </div>
    </div>
  );
}
