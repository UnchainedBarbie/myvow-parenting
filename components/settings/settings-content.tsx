"use client";

import { Suspense, useState, useEffect, useCallback, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bell, CalendarDays, Clock, Lock, MessageCircle, Pause, Shield, Sparkles } from "lucide-react";
import { showErrorToast, showSuccessToast } from "@/components/ui/toaster";
import { CommunicationChannels } from "@/components/settings/communication-channels";
import { CommunicationNotificationPreferences } from "@/components/settings/communication-notification-preferences";
import { FamilyManagement } from "@/components/family/family-management";
import { SubscriptionSection } from "@/components/settings/subscription-section";
import { CustodyScheduleSetup } from "@/components/custody/CustodyScheduleSetup";
import { SchoolCalendarSection } from "@/components/profile/school-calendar-section";
import { HolidayCustodySection } from "@/components/profile/holiday-custody-section";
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

export function SettingsContent({ profile, userId = null }: SettingsContentProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = settingsTabFromQuery(searchParams.get("tab"), searchParams.get("gmail"));
  const communicationSection = communicationSectionFromQuery(searchParams.get("section"));

  const [caseSettings, setCaseSettings] = useState<CaseSettings | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [children, setChildren] = useState<ChildOption[]>([]);

  const [appMode, setAppMode] = useState<AppMode>("partner");
  const [aiLevel, setAiLevel] = useState<AiModerationLevel>("standard");
  const [messageDelay, setMessageDelay] = useState(0);
  const [messagingWindowStart, setMessagingWindowStart] = useState("");
  const [messagingWindowEnd, setMessagingWindowEnd] = useState("");
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false);
  const [timezone, setTimezone] = useState<string>(
    profile?.timezone?.trim() ||
      (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "America/Denver")
  );

  const [pushNotifications, setPushNotifications] = useState(false);
  const [notificationFrequency, setNotificationFrequency] = useState<"immediate" | "daily">("immediate");

  const [userSettings, setUserSettings] = useState<{
    sage_message_review: boolean;
    proactive_sage_enabled: boolean;
    vow_references: boolean;
    default_pause_duration: string;
    send_read_receipts: boolean;
    delivery_window_enabled: boolean;
    delivery_start_time: string | null;
    delivery_end_time: string | null;
  } | null>(null);
  const [coolOffActive, setCoolOffActive] = useState<{ ends_at: string } | null>(null);
  const [showCoolOffSelector, setShowCoolOffSelector] = useState(false);
  const [startingCoolOff, setStartingCoolOff] = useState(false);
  const [coolOffHours, setCoolOffHours] = useState(4);
  const [endingCoolOff, setEndingCoolOff] = useState(false);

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
    if (gmail && !currentTab) {
      replaceQuery("communication", "channels");
    }
  }, [replaceQuery, searchParams]);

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
          setMessageDelay(Number(data.message_delay_minutes) ?? 0);
          setAiLevel((data.ai_moderation_level as AiModerationLevel) ?? "standard");
          setMessagingWindowStart(data.messaging_window_start ?? "");
          setMessagingWindowEnd(data.messaging_window_end ?? "");
          setQuietHoursEnabled(!!data.quiet_hours_enabled);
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
    let cancelled = false;
    Promise.all([
      fetch("/api/settings/user").then((r) => r.json()),
      fetch("/api/messages/cool-off").then((r) => r.json()),
    ]).then(([userData, coolData]) => {
      if (cancelled) return;
      if (userData.sage_message_review !== undefined) {
        setUserSettings({
          sage_message_review: userData.sage_message_review ?? true,
          proactive_sage_enabled: userData.proactive_sage_enabled ?? true,
          vow_references: userData.vow_references ?? true,
          default_pause_duration: userData.default_pause_duration ?? "2hours",
          send_read_receipts: userData.send_read_receipts ?? false,
          delivery_window_enabled: userData.delivery_window_enabled ?? false,
          delivery_start_time: userData.delivery_start_time ?? null,
          delivery_end_time: userData.delivery_end_time ?? null,
        });
      }
      setCoolOffActive((coolData as { active?: { ends_at: string } }).active ?? null);
    });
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

  const saveUserSetting = useCallback(async (field: string, value: boolean | string) => {
    const res = await fetch("/api/settings/user", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) return;
    await res.json().catch(() => ({}));
    setUserSettings((prev) => (prev ? { ...prev, [field]: value } : null));
  }, []);

  const hasCase = !!caseSettings?.case_id;
  const showCommunication = hasCase && (appMode === "coparenting" || appMode === "solo_coparenting");
  const showCustodySchedule = hasCase && (appMode === "coparenting" || appMode === "solo_coparenting");

  const caseDirty =
    hasCase &&
    caseSettings &&
    (messageDelay !== caseSettings.message_delay_minutes ||
      aiLevel !== caseSettings.ai_moderation_level ||
      (messagingWindowStart || "") !== (caseSettings.messaging_window_start ?? "") ||
      (messagingWindowEnd || "") !== (caseSettings.messaging_window_end ?? "") ||
      quietHoursEnabled !== caseSettings.quiet_hours_enabled);

  async function saveCaseSettings() {
    if (!hasCase || !caseDirty) return;
    setSettingsSaving(true);
    try {
      const res = await fetch("/api/cases/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: appMode,
          app_mode: appMode,
          message_delay_minutes: messageDelay,
          ai_moderation_level: aiLevel,
          messaging_window_start: messagingWindowStart || null,
          messaging_window_end: messagingWindowEnd || null,
          quiet_hours_enabled: quietHoursEnabled,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showErrorToast((err as { error?: string }).error ?? "Failed to save");
        return;
      }
      setCaseSettings((prev) =>
        prev
          ? {
              ...prev,
              app_mode: appMode,
              message_delay_minutes: messageDelay,
              ai_moderation_level: aiLevel,
              messaging_window_start: messagingWindowStart || null,
              messaging_window_end: messagingWindowEnd || null,
              quiet_hours_enabled: quietHoursEnabled,
            }
          : null
      );
      router.refresh();
      showSuccessToast("Settings saved");
    } finally {
      setSettingsSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <SettingsNav value={tab} onChange={(id) => replaceQuery(id as SettingsTabId)} />
      <div className={`${SETTINGS_MAX_WIDTH} min-w-0 flex-1 space-y-4`}>
        {caseDirty ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E8E4DC] bg-[#F7F5F1] px-3 py-2">
            <p className="text-sm text-[#2D3436]">You have unsaved communication or Sage settings.</p>
            <SettingsActionButton type="button" variant="primary" onClick={() => void saveCaseSettings()} disabled={settingsSaving}>
              {settingsSaving ? "Saving…" : "Save"}
            </SettingsActionButton>
          </div>
        ) : null}

        <SettingsTabPanel hidden={tab !== "account"} title="Account" description="Your login and timezone">
          <div className="space-y-3">
            <SettingsRow label="Name" value={profile?.full_name?.trim() || "Not recorded"} />
            <SettingsRow label="Login email" value={profile?.email ?? "Not recorded"} />
            <SettingsRow
              label="Timezone"
              description="Used for delivery windows, reports, and calendar events."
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
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "family"} title="Family" description="Co-parent, children, and family access">
          <FamilyManagement />
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "communication"} title="Communication" description="Channels, messaging hours, and cool-off">
          <SettingsTabs
            tabs={[
              { id: "channels", label: "Channels" },
              { id: "preferences", label: "Preferences" },
            ]}
            value={communicationSection}
            onChange={(section) => replaceQuery("communication", section)}
          />
          <div className={communicationSection === "channels" ? "space-y-4" : "hidden"} hidden={communicationSection !== "channels"}>
            <CommunicationChannels />
          </div>
          <div className={communicationSection === "preferences" ? "" : "hidden"} hidden={communicationSection !== "preferences"}>
            <SettingsSubsectionStack>
            {showCommunication ? (
              <SettingsSubsection icon={MessageCircle} title="Messaging">
                <div className="space-y-3">
                  <SettingsRow
                    label="Default pause"
                    value={
                      <SettingsSelect
                        value={userSettings?.default_pause_duration ?? "2hours"}
                        onChange={(event) => {
                          const value = event.target.value as "30min" | "2hours" | "until_tomorrow";
                          setUserSettings((prev) => (prev ? { ...prev, default_pause_duration: value } : null));
                          void saveUserSetting("default_pause_duration", value);
                        }}
                      >
                        <option value="30min">30 min</option>
                        <option value="2hours">2 hours</option>
                        <option value="until_tomorrow">Until tomorrow morning</option>
                      </SettingsSelect>
                    }
                  />
                  <SettingsCheckbox
                    id="send_read_receipts"
                    checked={userSettings?.send_read_receipts ?? false}
                    onChange={(checked) => {
                      setUserSettings((prev) => (prev ? { ...prev, send_read_receipts: checked } : null));
                      void saveUserSetting("send_read_receipts", checked);
                    }}
                    label="Send read receipts"
                    description="Read receipts are visible to your co-parent."
                  />
                  <SettingsRow
                    label="Cool-off delay"
                    description="Add a pause before messages are sent."
                    value={
                      <SettingsSelect
                        value={
                          messageDelay === 0 || messageDelay === 5 || messageDelay === 15 || messageDelay === 30 || messageDelay === 60
                            ? String(messageDelay)
                            : "0"
                        }
                        onChange={(event) => setMessageDelay(Number(event.target.value))}
                      >
                        <option value="0">None</option>
                        <option value="5">5 minutes</option>
                        <option value="15">15 minutes</option>
                        <option value="30">30 minutes</option>
                        <option value="60">1 hour</option>
                      </SettingsSelect>
                    }
                  />
                  <SettingsCheckbox
                    id="messaging_hours_enabled"
                    checked={quietHoursEnabled}
                    onChange={setQuietHoursEnabled}
                    label="Enable messaging hours"
                    description="Only receive co-parent messages during these hours."
                  />
                  {quietHoursEnabled ? (
                    <SettingsRow
                      label="Messaging hours"
                      value={
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            value={messagingWindowStart}
                            onChange={(event) => setMessagingWindowStart(event.target.value)}
                            className="h-9 rounded-md border border-[#E8E4DC] bg-white px-2 text-sm text-[#2D3436]"
                          />
                          <span className={SETTINGS_SUPPORTING}>to</span>
                          <input
                            type="time"
                            value={messagingWindowEnd}
                            onChange={(event) => setMessagingWindowEnd(event.target.value)}
                            className="h-9 rounded-md border border-[#E8E4DC] bg-white px-2 text-sm text-[#2D3436]"
                          />
                        </div>
                      }
                    />
                  ) : null}
                </div>
              </SettingsSubsection>
            ) : (
              <p className={SETTINGS_SUPPORTING}>Messaging preferences are available when this case includes a co-parent.</p>
            )}

            <SettingsSubsection icon={Clock} title="Delivery window" description="Control when co-parent messages are delivered to you.">
              <div className="space-y-3">
                <SettingsCheckbox
                  id="delivery_window_enabled"
                  checked={userSettings?.delivery_window_enabled ?? false}
                  onChange={async (checked) => {
                    setUserSettings((prev) => (prev ? { ...prev, delivery_window_enabled: checked } : null));
                    await saveUserSetting("delivery_window_enabled", checked);
                  }}
                  label="Enable delivery window"
                />
                {userSettings?.delivery_window_enabled ? (
                  <SettingsRow
                    label="Deliver between"
                    description="Messages outside this window will be delivered when your window opens. Emergency messages always come through immediately."
                    value={
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="time"
                          value={userSettings?.delivery_start_time ?? ""}
                          onChange={async (event) => {
                            const value = event.target.value || null;
                            setUserSettings((prev) => (prev ? { ...prev, delivery_start_time: value } : null));
                            await saveUserSetting("delivery_start_time", value ?? "");
                          }}
                          className="h-9 w-28 rounded-md border border-[#E8E4DC] bg-white px-2 text-sm text-[#2D3436]"
                        />
                        <span className={SETTINGS_SUPPORTING}>to</span>
                        <input
                          type="time"
                          value={userSettings?.delivery_end_time ?? ""}
                          onChange={async (event) => {
                            const value = event.target.value || null;
                            setUserSettings((prev) => (prev ? { ...prev, delivery_end_time: value } : null));
                            await saveUserSetting("delivery_end_time", value ?? "");
                          }}
                          className="h-9 w-28 rounded-md border border-[#E8E4DC] bg-white px-2 text-sm text-[#2D3436]"
                        />
                      </div>
                    }
                  />
                ) : null}
              </div>
            </SettingsSubsection>

            <SettingsSubsection icon={Pause} title="Cool-off" description="Take a private break from messaging">
              <div className="space-y-3">
                {!coolOffActive ? (
                  <>
                    <SettingsActionButton type="button" onClick={() => setShowCoolOffSelector((value) => !value)}>
                      Take a cool-off break
                    </SettingsActionButton>
                    {showCoolOffSelector ? (
                      <div className="space-y-3">
                        <p className="text-sm font-medium text-[#2D3436]">Duration</p>
                        <div className="flex flex-wrap gap-2">
                          {[1, 4, 12, 24, 48].map((hours) => (
                            <button
                              key={hours}
                              type="button"
                              onClick={() => setCoolOffHours(hours)}
                              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                                coolOffHours === hours
                                  ? "border-[#7C8B6E] bg-[#F2F5EF] text-[#5B7A52]"
                                  : "border-[#E8E4DC] bg-white text-[#2D3436] hover:bg-[#F7F5F1]"
                              }`}
                            >
                              {hours === 1 ? "1 hour" : `${hours} hours`}
                            </button>
                          ))}
                        </div>
                        <SettingsActionButton
                          type="button"
                          variant="primary"
                          disabled={startingCoolOff}
                          onClick={async () => {
                            setStartingCoolOff(true);
                            try {
                              const res = await fetch("/api/messages/cool-off", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ hours: coolOffHours }),
                              });
                              const data = await res.json().catch(() => ({}));
                              if (res.ok && data.ends_at) {
                                setCoolOffActive({ ends_at: data.ends_at });
                                setShowCoolOffSelector(false);
                              } else {
                                showErrorToast((data as { error?: string }).error ?? "Could not start cool-off.");
                              }
                            } finally {
                              setStartingCoolOff(false);
                            }
                          }}
                        >
                          {startingCoolOff ? "Starting…" : "Start cool-off"}
                        </SettingsActionButton>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-[#2D3436]">
                      Cool-off active — ends at{" "}
                      {new Date(coolOffActive.ends_at).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                    <SettingsActionButton
                      type="button"
                      disabled={endingCoolOff}
                      onClick={async () => {
                        setEndingCoolOff(true);
                        try {
                          const res = await fetch("/api/messages/cool-off", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ end_early: true }),
                          });
                          if (res.ok) setCoolOffActive(null);
                        } finally {
                          setEndingCoolOff(false);
                        }
                      }}
                    >
                      {endingCoolOff ? "Ending…" : "End early"}
                    </SettingsActionButton>
                  </div>
                )}
                <p className={SETTINGS_SUPPORTING}>
                  During cool-off, you cannot send messages. Incoming messages are held until your break ends. Your co-parent will not know you are on a break.
                </p>
                <p className={SETTINGS_SUPPORTING}>Emergency messages from your co-parent will still come through.</p>
              </div>
            </SettingsSubsection>
            </SettingsSubsectionStack>
          </div>
        </SettingsTabPanel>

        <SettingsTabPanel hidden={tab !== "sage"} title="Sage" description="How Sage reviews and supports your communication">
          <SettingsSubsectionStack>
            {showCommunication ? (
              <SettingsSubsection icon={Shield} title="Message moderation">
                <SettingsRow
                  label="Message moderation"
                  description="Sage reviews messages before they send. Off: no AI review. Gentle: Sage suggests rewrites but you can override. Full: blocks messages that fail tone check."
                  value={
                    <SettingsSelect
                      value={aiLevel === "high" ? "full" : aiLevel === "standard" ? "gentle" : "off"}
                      onChange={(event) => {
                        const value = event.target.value;
                        setAiLevel(value === "full" ? "high" : value === "gentle" ? "standard" : "off");
                      }}
                    >
                      <option value="off">Off</option>
                      <option value="gentle">Gentle</option>
                      <option value="full">Full</option>
                    </SettingsSelect>
                  }
                />
              </SettingsSubsection>
            ) : null}
            <SettingsSubsection icon={Sparkles} title="Sage support" description="Control how Sage supports your communication">
              <div className="space-y-3">
                <SettingsCheckbox
                  id="sage_message_review"
                  checked={userSettings?.sage_message_review ?? true}
                  onChange={(checked) => {
                    setUserSettings((prev) => (prev ? { ...prev, sage_message_review: checked } : null));
                    void saveUserSetting("sage_message_review", checked);
                  }}
                  label="Sage message review"
                  description="Sage reviews messages before sending."
                />
                <SettingsCheckbox
                  id="proactive_nudges"
                  checked={userSettings?.proactive_sage_enabled ?? true}
                  onChange={(checked) => {
                    setUserSettings((prev) => (prev ? { ...prev, proactive_sage_enabled: checked } : null));
                    void saveUserSetting("proactive_sage_enabled", checked);
                  }}
                  label="Proactive nudges"
                  description="Sage suggests support when conversations get tense."
                />
                <SettingsCheckbox
                  id="vow_references"
                  checked={userSettings?.vow_references ?? true}
                  onChange={(checked) => {
                    setUserSettings((prev) => (prev ? { ...prev, vow_references: checked } : null));
                    void saveUserSetting("vow_references", checked);
                  }}
                  label="Vow references"
                  description="Sage may gently reference your vow during private coaching."
                />
                <p className={SETTINGS_SUPPORTING}>
                  These settings apply to all conversations. You can override per conversation from the thread header.
                </p>
              </div>
            </SettingsSubsection>
          </SettingsSubsectionStack>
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
                <SettingsSubsection icon={CalendarDays} title="Parenting Time" description="Choose the rotation that matches your parenting time.">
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
            <SettingsSubsection icon={Bell} title="On this device" description="These choices stay on this device.">
            <div className="space-y-4">
            <SettingsCheckbox
              id="push_notifications"
              checked={pushNotifications}
              onChange={setPushNotifications}
              label="Push notifications"
            />
            <SettingsRow
              label="Notification frequency"
              description="Notification preferences are device-specific."
              value={
                <SettingsSelect
                  value={notificationFrequency}
                  onChange={(event) => setNotificationFrequency(event.target.value as "immediate" | "daily")}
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

        <SettingsTabPanel
          hidden={tab !== "privacy"}
          title="Privacy & Security"
          description="What's shared, what stays private, and account security"
        >
          <SettingsSubsectionStack>
            <SettingsSubsection icon={Lock} title="Privacy">
            <ul className="space-y-2">
              {[
                "Your vows are always private",
                "Sage coaching conversations are always private",
                "Cool-off breaks are always private",
                "Thread summaries may appear in reports",
                "Structured pauses appear in reports as neutral events",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2 text-sm text-[#2D3436]">
                  <Lock className="h-4 w-4 shrink-0 text-[#7C8B6E]" />
                  {item}
                </li>
              ))}
            </ul>
            </SettingsSubsection>
            <SettingsSubsection icon={Shield} title="Account security">
            <div className="flex flex-wrap items-center gap-2">
              <SettingsActionButton type="button" onClick={() => router.push("/settings/change-password")}>
                Change Password
              </SettingsActionButton>
              <SettingsActionButton
                type="button"
                variant="danger"
                onClick={() => {
                  showErrorToast("Account deletion will permanently remove your data. This flow is not yet enabled.");
                }}
              >
                Delete Account
              </SettingsActionButton>
            </div>
            </SettingsSubsection>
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
