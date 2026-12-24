import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const settingsUi = readFileSync(resolve("components/settings/settings-ui.tsx"), "utf8");
assert.match(settingsUi, /SettingsNav/);
assert.match(settingsUi, /SettingsSubsection/);
assert.match(settingsUi, /SettingsSubsectionStack/);
assert.match(settingsUi, /text-\[#7B9E87\]/);
assert.match(settingsUi, /pt-7/);
assert.match(settingsUi, /SettingsRow/);
assert.match(settingsUi, /SettingsEditableRow/);
assert.match(settingsUi, /SettingsStatus/);
assert.match(settingsUi, /SettingsActionButton/);
assert.match(settingsUi, /SettingsTabs/);
assert.match(settingsUi, /FamilyMemberRow/);
assert.match(settingsUi, /SettingsField/);
assert.match(settingsUi, /SettingsDivider/);
assert.match(settingsUi, /max-w-\[760px\]/);
assert.match(settingsUi, /text-\[20px\]/);
assert.match(settingsUi, /text-\[16px\]/);
assert.match(settingsUi, /text-\[13px\]/);
assert.match(settingsUi, /text-sm font-medium text-\[#2D3436\]/);
assert.match(settingsUi, /lg:hidden/);
assert.match(settingsUi, /hidden lg:flex/);

const settingsPage = readFileSync(resolve("app/(dashboard)/settings/page.tsx"), "utf8");
assert.match(settingsPage, /text-\[24px\]/);
assert.match(settingsPage, /Suspense/);

const settingsContent = readFileSync(resolve("components/settings/settings-content.tsx"), "utf8");
assert.match(settingsContent, /SettingsNav/);
assert.match(settingsContent, /title="Account"/);
assert.match(settingsContent, /title="Family"/);
assert.match(settingsContent, /title="Communication"/);
assert.match(settingsContent, /title="Sage"/);
assert.match(settingsContent, /title="Parenting Schedule"/);
assert.match(settingsContent, /title="Notifications"/);
assert.match(settingsContent, /title="Subscription"/);
assert.doesNotMatch(settingsContent, /title="Privacy & Security"/);
assert.match(settingsContent, /title="Personal information"/);
assert.match(settingsContent, /title="Security"/);
assert.match(settingsContent, /title="Account management"/);
assert.match(settingsContent, /Sage coaching conversations stay private/);
assert.match(settingsContent, /Your co-parent is not told that you started a cool-off/);
assert.match(settingsContent, /Login email/);
assert.match(settingsContent, /FamilyManagement/);
assert.match(settingsContent, /CommunicationChannels/);
assert.match(settingsContent, /label: "Channels"/);
assert.match(settingsContent, /label: "Preferences"/);
assert.match(settingsContent, /Message moderation/);
assert.match(settingsContent, /Default pause/);
assert.match(settingsContent, /Send read receipts/);
assert.match(settingsContent, /Cool-off delay/);
assert.match(settingsContent, /Enable messaging hours/);
assert.match(settingsContent, /Enable delivery window/);
assert.match(settingsContent, /Take a cool-off break/);
assert.match(settingsContent, /Sage message review/);
assert.match(settingsContent, /CustodyScheduleSetup/);
assert.match(settingsContent, /title="Parenting Time"/);
assert.match(settingsContent, /SettingsSubsectionStack/);
assert.match(settingsContent, /SchoolCalendarSection/);
assert.match(settingsContent, /HolidayCustodySection/);
assert.doesNotMatch(settingsContent, /Custody schedule/);
assert.match(settingsContent, /CommunicationNotificationPreferences/);
assert.match(settingsContent, /Change Password/);
assert.match(settingsContent, /Delete Account/);
assert.match(settingsContent, /SubscriptionSection/);
assert.match(settingsContent, /You have unsaved communication or Sage settings/);
assert.doesNotMatch(settingsContent, /Expand all/);
assert.doesNotMatch(settingsContent, /Collapse all/);
assert.doesNotMatch(settingsContent, /SettingsExpandableSection/);
assert.doesNotMatch(settingsContent, /text-\[11px\]/);
assert.doesNotMatch(settingsContent, /text-xs font-medium/);

const account = settingsContent.indexOf('title="Account"');
const family = settingsContent.indexOf('title="Family"');
const communication = settingsContent.indexOf('title="Communication"');
const sage = settingsContent.indexOf('title="Sage"');
const schedule = settingsContent.indexOf('title="Parenting Schedule"');
const notifications = settingsContent.indexOf('title="Notifications"');
const subscription = settingsContent.indexOf('title="Subscription"');
assert.ok(account < family);
assert.ok(family < communication);
assert.ok(communication < sage);
assert.ok(sage < schedule);
assert.ok(schedule < notifications);
assert.ok(notifications < subscription);

const moderation = settingsContent.indexOf("Message moderation");
const sagePanel = settingsContent.indexOf('title="Sage"');
assert.ok(moderation > sagePanel);

const channelsUi = readFileSync(resolve("components/settings/communication-channels.tsx"), "utf8");
assert.match(channelsUi, /SettingsRow|Field/);
assert.match(channelsUi, /SettingsTabs/);
assert.match(channelsUi, /SETTINGS_MAX_WIDTH/);

const familyUi = readFileSync(resolve("components/family/family-management.tsx"), "utf8");
assert.match(familyUi, /FamilyMemberRow/);
assert.match(familyUi, /SettingsSubsection/);

const subscriptionUi = readFileSync(resolve("components/settings/subscription-section.tsx"), "utf8");
assert.match(subscriptionUi, /SettingsRow/);
assert.match(subscriptionUi, /compareOpen/);
assert.match(subscriptionUi, /Current plan/);

const holidayUi = readFileSync(resolve("components/profile/holiday-custody-section.tsx"), "utf8");
assert.match(holidayUi, /\/api\/holiday-custody/);
assert.match(holidayUi, /Import from court order/);
assert.match(holidayUi, /Holidays & Special Days/);
assert.match(holidayUi, /Add Holiday or Special Day/);
assert.match(holidayUi, /No holidays or special days for this year/);
assert.match(holidayUi, /showAdd/);

const schoolUi = readFileSync(resolve("components/profile/school-calendar-section.tsx"), "utf8");
assert.match(schoolUi, /SettingsSubsection/);
assert.match(schoolUi, /School Calendars/);
assert.match(schoolUi, /Add School Calendar/);
assert.match(schoolUi, /No school calendars yet/);
assert.match(schoolUi, /\/api\/school-calendar/);
assert.doesNotMatch(schoolUi, /text-xs/);
const calendarList = schoolUi.indexOf("calendars.map");
const importForm = schoolUi.indexOf("Calendar URL");
assert.ok(calendarList > 0 && importForm > calendarList);

const designDoc = readFileSync(resolve("docs/design-system.md"), "utf8");
assert.match(designDoc, /24px/);
assert.match(designDoc, /760px/);
assert.match(designDoc, /SettingsRow/);
assert.match(designDoc, /SettingsNav/);
assert.match(designDoc, /vertical tabs/);
assert.match(designDoc, /Parenting Time/);
assert.match(designDoc, /24–32px/);
assert.match(designDoc, /Older Privacy & Security links open Account/);
assert.doesNotMatch(designDoc, /7\. Privacy & Security/);

const settingsNav = readFileSync(resolve("components/settings/settings-ui.tsx"), "utf8");
assert.doesNotMatch(settingsNav, /Privacy & Security/);

const reportsPage = readFileSync(resolve("app/(dashboard)/reports/page.tsx"), "utf8");
assert.match(reportsPage, /Thread summaries and structured pauses are not added as separate report events/);

const myVow = readFileSync(resolve("components/my-vow/my-vow-client.tsx"), "utf8");
assert.match(myVow, /Your vows stay private to you/);

console.log("settings design system tests passed");
