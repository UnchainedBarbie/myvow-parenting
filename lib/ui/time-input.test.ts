/**
 * Run with: npx tsx lib/ui/time-input.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TIME_MINUTES,
  composeTimeValue,
  formatTimeInputDisplay,
  normalizeTimeInputValue,
  openNativeTimePicker,
  twelveHourParts,
  type TimePickerTarget,
} from "@/components/ui/time-input";

function target(showPicker?: () => void): TimePickerTarget {
  return {
    showPicker,
    getBoundingClientRect: () => ({ left: 0, right: 160 }),
  };
}

let opened = 0;
const input = target(() => {
  opened += 1;
});

assert.equal(openNativeTimePicker(input, { detail: 1, clientX: 20 }), "opened");
assert.equal(opened, 1);
assert.equal(openNativeTimePicker(input, { detail: 0, clientX: 20 }), "skipped");
assert.equal(opened, 1);
assert.equal(openNativeTimePicker(input, { detail: 1, clientX: 150 }), "skipped");
assert.equal(opened, 1);
assert.equal(openNativeTimePicker(target(), { detail: 1, clientX: 20 }), "unsupported");
assert.equal(
  openNativeTimePicker(
    target(() => {
      throw new Error("showPicker unsupported");
    }),
    { detail: 1, clientX: 20 }
  ),
  "failed"
);

assert.equal(TIME_MINUTES.length, 60);
assert.equal(TIME_MINUTES[0], "00");
assert.equal(TIME_MINUTES[59], "59");
assert.equal(TIME_MINUTES.every((minute) => /^\d{2}$/.test(minute)), true);
assert.equal(TIME_MINUTES.includes("00"), true);

assert.equal(normalizeTimeInputValue("16:00"), "16:00");
assert.equal(normalizeTimeInputValue("16:00:00"), "16:00");
assert.equal(normalizeTimeInputValue("16:00:00.000"), "16:00");
assert.deepEqual(twelveHourParts("16:00"), { hour: "04", minute: "00", period: "PM" });
assert.deepEqual(twelveHourParts("16:00:00"), { hour: "04", minute: "00", period: "PM" });
assert.equal(composeTimeValue("04", "00", "PM"), "16:00");
assert.equal(composeTimeValue("04", "00", "AM"), "04:00");
assert.equal(composeTimeValue("12", "00", "AM"), "00:00");
assert.equal(composeTimeValue("12", "00", "PM"), "12:00");
assert.equal(formatTimeInputDisplay("16:00"), "04:00 PM");
assert.equal(formatTimeInputDisplay("16:00:00"), "04:00 PM");

const saved = composeTimeValue("04", "00", "PM");
const restored = formatTimeInputDisplay(normalizeTimeInputValue(`${saved}:00`));
assert.equal(saved, "16:00");
assert.equal(restored, "04:00 PM");

const component = readFileSync(resolve("components/ui/time-input.tsx"), "utf8");
assert.match(component, /TIME_MINUTES/);
assert.match(component, /padStart\(2, "0"\)/);
assert.match(component, /cursor-pointer/);
assert.match(component, /min-w-\[9\.25rem\]/);
assert.match(component, /AM/);
assert.match(component, /PM/);
assert.match(component, /aria-label="Choose time"/);
assert.match(component, /label="Minute"/);
assert.match(component, /setDraft\(formatTimeInputDisplay\(composed\)\)/);
assert.match(component, /emitChange\(onChange, composed\)/);
assert.doesNotMatch(component, /commit\(composeTimeValue/);
assert.doesNotMatch(component, /fetch\(/);
assert.doesNotMatch(component, /releaseHeldNotificationsForUser/);

for (const file of [
  "components/settings/communication-preferences.tsx",
  "components/calendar/add-event-form.tsx",
  "components/calendar/calendar-month-kids.tsx",
  "components/calendar/event-detail-modal.tsx",
]) {
  const source = readFileSync(resolve(file), "utf8");
  assert.match(source, /TimeInput/);
  assert.doesNotMatch(source, /type="time"/);
}

const preferences = readFileSync(resolve("components/settings/communication-preferences.tsx"), "utf8");
assert.match(preferences, /delivery_start_time: event\.target\.value \|\| null/);
assert.match(preferences, /delivery_end_time: event\.target\.value \|\| null/);
assert.match(preferences, /prefs\.delivery_start_time \?\? ""/);
assert.match(preferences, /prefs\.delivery_end_time \?\? ""/);
assert.doesNotMatch(preferences, /saveUserSetting/);

const hours = readFileSync(resolve("lib/communication/hours.ts"), "utf8");
assert.match(hours, /America\/Denver/);
assert.match(hours, /timeZone/);

console.log("time input tests passed");
