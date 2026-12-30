/**
 * Run with: npx tsx lib/settings/save-session.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  communicationHoursDraftError,
  communicationHoursDraftLabel,
  readDeviceNotificationSettings,
  sameSettingsValue,
} from "@/lib/settings/save-session";
import { readCompleteCommunicationHours } from "@/lib/settings/communication-hours-save";

assert.equal(communicationHoursDraftError({ enabled: false, start: null, end: null }), null);
assert.equal(communicationHoursDraftError({ enabled: true, start: "16:01", end: null }), "Enter both a start time and an end time.");
assert.equal(communicationHoursDraftError({ enabled: true, start: "16:01", end: "21:00" }), null);
assert.equal(readCompleteCommunicationHours({ delivery_end_time: "16:00" }).status, "invalid");
assert.equal(
  readCompleteCommunicationHours({
    delivery_window_enabled: true,
    delivery_start_time: "16:01",
    delivery_end_time: "21:00",
  }).status,
  "complete"
);
assert.match(
  communicationHoursDraftLabel({ enabled: true, start: "16:01", end: "21:00" }) ?? "",
  /4:01 PM to 9:00 PM/
);
assert.match(
  communicationHoursDraftLabel({ enabled: true, start: "16:01", end: "16:00" }) ?? "",
  /overnight|next day|until 4:00 PM/i
);
assert.equal(sameSettingsValue({ a: 1 }, { a: 1 }), true);
assert.equal(readDeviceNotificationSettings(null).notificationFrequency, "immediate");
assert.equal(readDeviceNotificationSettings('{"pushNotifications":true,"notificationFrequency":"daily"}').pushNotifications, true);

const saveUi = readFileSync(resolve("components/settings/settings-save.tsx"), "utf8");
assert.match(saveUi, /Save Changes/);
assert.match(saveUi, /Discard/);
assert.match(saveUi, /beforeunload/);
assert.match(saveUi, /Changes saved/);
assert.match(saveUi, /savingRef/);

const preferences = readFileSync(resolve("components/settings/communication-preferences.tsx"), "utf8");
assert.match(preferences, /useSettingsSaveSection/);
assert.match(preferences, /delivery_window_enabled/);
assert.match(preferences, /delivery_start_time/);
assert.match(preferences, /delivery_end_time/);
assert.doesNotMatch(preferences, /saveUserSetting\(/);
assert.match(preferences, /communicationHoursDraftLabel/);

const sage = readFileSync(resolve("components/settings/sage-personalization-settings.tsx"), "utf8");
assert.match(sage, /useSettingsSaveSection/);
assert.doesNotMatch(sage, /void save\(/);

const notices = readFileSync(resolve("components/settings/communication-notification-preferences.tsx"), "utf8");
assert.match(notices, /useSettingsSaveSection/);
assert.doesNotMatch(notices, /savePreference/);

const account = readFileSync(resolve("components/settings/settings-content.tsx"), "utf8");
assert.match(account, /SettingsSaveProvider/);
assert.match(account, /timezone/);
assert.doesNotMatch(account, /You have unsaved communication or Sage settings/);

const family = readFileSync(resolve("components/family/family-management.tsx"), "utf8");
assert.match(family, /useSettingsSaveSection/);
assert.match(family, /kid_sage_tone/);
assert.doesNotMatch(family, /void saveSageTone/);

const userRoute = readFileSync(resolve("app/api/settings/user/route.ts"), "utf8");
assert.match(userRoute, /timezone/);
assert.match(userRoute, /delivery_window_enabled/);
assert.match(userRoute, /readCompleteCommunicationHours/);
assert.match(userRoute, /Communication hours could not be confirmed/);

const design = readFileSync(resolve("docs/design-system.md"), "utf8");
assert.match(design, /Save Changes/);
assert.match(design, /explicit sav/i);

const autoSaveFiles = [
  "components/settings/communication-preferences.tsx",
  "components/settings/sage-personalization-settings.tsx",
  "components/settings/communication-notification-preferences.tsx",
  "components/settings/settings-content.tsx",
];
for (const file of autoSaveFiles) {
  const source = readFileSync(resolve(file), "utf8");
  assert.doesNotMatch(source, /onChange=\{\(checked\) => void save/);
  assert.doesNotMatch(source, /onChange=\{\(event\) => void save/);
}

console.log("settings save session tests passed");
