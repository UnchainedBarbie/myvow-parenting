"use client";

import { useEffect, useState } from "react";
import { Clock, Pause, Send } from "lucide-react";
import { TimeInput } from "@/components/ui/time-input";
import { showErrorToast } from "@/components/ui/toaster";
import {
  SETTINGS_SUPPORTING,
  SettingsActionButton,
  SettingsCheckbox,
  SettingsRow,
  SettingsSelect,
  SettingsSubsection,
  SettingsSubsectionStack,
} from "@/components/settings/settings-ui";
import { communicationHoursWindowLabel } from "@/lib/communication/hours";
import { URGENT_DISCLAIMER } from "@/lib/communication/urgent";
import { COOL_OFF_HOUR_OPTIONS, SCHEDULED_SEND_TIMING_NOTE, sendingDelayLabel } from "@/lib/communication/sending-delay";

type UserPrefs = {
  delivery_window_enabled: boolean;
  delivery_start_time: string | null;
  delivery_end_time: string | null;
  sending_delay_minutes: number;
};

type HeldSend = {
  id: string;
  scheduled_for: string;
  status: string;
  hold_reason?: string | null;
  last_error?: string | null;
};

export function CommunicationPreferences({ showCommunication }: { showCommunication: boolean }) {
  const [prefs, setPrefs] = useState<UserPrefs | null>(null);
  const [coolOffActive, setCoolOffActive] = useState<{ ends_at: string } | null>(null);
  const [showCoolOffSelector, setShowCoolOffSelector] = useState(false);
  const [startingCoolOff, setStartingCoolOff] = useState(false);
  const [coolOffHours, setCoolOffHours] = useState(4);
  const [endingCoolOff, setEndingCoolOff] = useState(false);
  const [heldSends, setHeldSends] = useState<HeldSend[]>([]);
  const [confirmingHeld, setConfirmingHeld] = useState(false);

  async function reload() {
    const [userData, coolData, sendData] = await Promise.all([
      fetch("/api/settings/user").then((r) => r.json()),
      fetch("/api/messages/cool-off").then((r) => r.json()),
      fetch("/api/messages/scheduled-sends").then((r) => r.json()).catch(() => ({ sends: [] })),
    ]);
    setPrefs({
      delivery_window_enabled: userData.delivery_window_enabled ?? false,
      delivery_start_time: userData.delivery_start_time ?? null,
      delivery_end_time: userData.delivery_end_time ?? null,
      sending_delay_minutes: userData.sending_delay_minutes ?? 0,
    });
    setCoolOffActive((coolData as { active?: { ends_at: string } }).active ?? null);
    setHeldSends(
      Array.isArray((sendData as { sends?: HeldSend[] }).sends)
        ? (sendData as { sends: HeldSend[] }).sends.filter((row) => row.status === "held" || row.status === "scheduled")
        : []
    );
  }

  useEffect(() => {
    void reload();
  }, []);

  async function saveUserSetting(field: string, value: boolean | string | number) {
    const res = await fetch("/api/settings/user", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showErrorToast((err as { error?: string }).error ?? "Could not save this preference");
      await reload();
      return;
    }
    setPrefs((prev) => (prev ? { ...prev, [field]: value } : prev));
    await reload();
  }

  if (!showCommunication) {
    return <p className={SETTINGS_SUPPORTING}>Communication preferences are available when this case includes a co-parent.</p>;
  }

  return (
    <SettingsSubsectionStack>
      <SettingsSubsection
        icon={Clock}
        title="Receiving communications"
        description="Received messages still appear in Messages and in the official record."
        info="These choices change when you are notified. They do not stop messages from being received or saved."
      >
        <div className="space-y-3">
          <SettingsCheckbox
            id="communication_hours_enabled"
            checked={prefs?.delivery_window_enabled ?? false}
            onChange={(checked) => void saveUserSetting("delivery_window_enabled", checked)}
            label="Limit routine notifications to certain hours"
            description="Only routine notices wait until these hours."
            info="Messages are still received, saved, and available when you open MyVow."
          />
          {prefs?.delivery_window_enabled ? (
            <SettingsRow
              label="Notify me between"
              info="Uses your account timezone. Overnight hours are allowed."
              value={
                <div className="flex flex-wrap items-center gap-2">
                  <TimeInput
                    aria-label="Notification start time"
                    value={prefs.delivery_start_time ?? ""}
                    onChange={(event) => void saveUserSetting("delivery_start_time", event.target.value)}
                  />
                  <span className={SETTINGS_SUPPORTING}>to</span>
                  <TimeInput
                    aria-label="Notification end time"
                    value={prefs.delivery_end_time ?? ""}
                    onChange={(event) => void saveUserSetting("delivery_end_time", event.target.value)}
                  />
                </div>
              }
            />
          ) : null}
          {prefs?.delivery_window_enabled &&
          communicationHoursWindowLabel(prefs.delivery_start_time, prefs.delivery_end_time) ? (
            <p className={SETTINGS_SUPPORTING}>
              {communicationHoursWindowLabel(prefs.delivery_start_time, prefs.delivery_end_time)}
            </p>
          ) : null}
          <p className={SETTINGS_SUPPORTING}>{URGENT_DISCLAIMER}</p>
        </div>
      </SettingsSubsection>

      <SettingsSubsection
        icon={Send}
        title="Sending communications"
        description="A delay starts only after you review and approve the final message."
      >
        <div className="space-y-3">
          <SettingsRow
            label="Send after approval"
            description="You can cancel a delayed message until sending begins."
            info={`Editing a delayed message requires another review. ${SCHEDULED_SEND_TIMING_NOTE}`}
            value={
              <SettingsSelect
                value={String(prefs?.sending_delay_minutes ?? 0)}
                onChange={(event) => void saveUserSetting("sending_delay_minutes", Number(event.target.value))}
              >
                {[0, 5, 15, 30, 60].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {sendingDelayLabel(minutes)}
                  </option>
                ))}
              </SettingsSelect>
            }
          />
          {heldSends.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-[#2D3436]">Approved messages waiting to send</p>
              {heldSends.map((send) => (
                <div key={send.id} className="flex flex-wrap items-center justify-between gap-2">
                  <p className={SETTINGS_SUPPORTING}>
                    {send.hold_reason === "recipient_changed"
                      ? "The recipient address changed. Review and approve this message again before it can send."
                      : send.status === "held"
                        ? "Held because of a break. This will not send unless you confirm it."
                        : `Scheduled for ${new Date(send.scheduled_for).toLocaleString()}`}
                  </p>
                  {send.status === "scheduled" || send.status === "held" ? (
                    <SettingsActionButton
                      type="button"
                      onClick={async () => {
                        const res = await fetch("/api/messages/scheduled-sends", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "cancel", id: send.id }),
                        });
                        if (!res.ok) {
                          const err = await res.json().catch(() => ({}));
                          showErrorToast((err as { error?: string }).error ?? "Could not cancel this message");
                        }
                        await reload();
                      }}
                    >
                      Cancel
                    </SettingsActionButton>
                  ) : null}
                </div>
              ))}
              {heldSends.some((send) => send.status === "held" && send.hold_reason !== "recipient_changed") && !coolOffActive ? (
                <SettingsActionButton
                  type="button"
                  disabled={confirmingHeld}
                  onClick={async () => {
                    setConfirmingHeld(true);
                    try {
                      const res = await fetch("/api/messages/scheduled-sends", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "confirm_held" }),
                      });
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        showErrorToast((err as { error?: string }).error ?? "Could not confirm held messages");
                      }
                      await reload();
                    } finally {
                      setConfirmingHeld(false);
                    }
                  }}
                >
                  {confirmingHeld ? "Confirming…" : "Confirm held messages"}
                </SettingsActionButton>
              ) : null}
            </div>
          ) : null}
        </div>
      </SettingsSubsection>

      <SettingsSubsection
        icon={Pause}
        title="Taking a break"
        description="A break is private. Your co-parent is not told that you started one."
        info="During a break, routine notifications and ordinary sending pause. Incoming messages are still received, saved, and available if you open Messages. Sage coaching stays available. Approved messages waiting to send are held and will not send during or after the break unless you confirm them."
      >
        <div className="space-y-3">
          {!coolOffActive ? (
            <>
              <SettingsActionButton type="button" onClick={() => setShowCoolOffSelector((value) => !value)}>
                Take a break
              </SettingsActionButton>
              {showCoolOffSelector ? (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-[#2D3436]">Duration</p>
                  <div className="flex flex-wrap gap-2">
                    {COOL_OFF_HOUR_OPTIONS.map((hours) => (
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
                          await reload();
                        } else {
                          showErrorToast((data as { error?: string }).error ?? "Could not start the break.");
                        }
                      } finally {
                        setStartingCoolOff(false);
                      }
                    }}
                  >
                    {startingCoolOff ? "Starting…" : "Start break"}
                  </SettingsActionButton>
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-[#2D3436]">
                Break active until{" "}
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
                    if (res.ok) {
                      setCoolOffActive(null);
                      await reload();
                    }
                  } finally {
                    setEndingCoolOff(false);
                  }
                }}
              >
                {endingCoolOff ? "Ending…" : "End break early"}
              </SettingsActionButton>
            </div>
          )}
          <p className={SETTINGS_SUPPORTING}>
            Incoming messages are still received and saved. Held messages will not send unless you confirm them.
          </p>
        </div>
      </SettingsSubsection>
    </SettingsSubsectionStack>
  );
}
