/**
 * Run with: npx tsx lib/ui/time-input.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { openNativeTimePicker, type TimePickerTarget } from "@/components/ui/time-input";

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

const component = readFileSync(resolve("components/ui/time-input.tsx"), "utf8");
assert.match(component, /type="time"/);
assert.match(component, /cursor-pointer/);
assert.match(component, /min-w-\[9\.25rem\]/);
assert.match(component, /openNativeTimePicker/);
assert.doesNotMatch(component, /preventDefault/);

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
assert.match(preferences, /saveUserSetting\("delivery_start_time"/);
assert.match(preferences, /saveUserSetting\("delivery_end_time"/);
assert.match(preferences, /prefs\.delivery_start_time \?\? ""/);
assert.match(preferences, /prefs\.delivery_end_time \?\? ""/);

console.log("time input tests passed");
