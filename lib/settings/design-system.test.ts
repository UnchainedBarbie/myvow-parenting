import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const settingsUi = readFileSync(resolve("components/settings/settings-ui.tsx"), "utf8");
assert.match(settingsUi, /SettingsNav/);
assert.match(settingsUi, /SettingsSubsection/);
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
assert.match(settingsContent, /title="Privacy & Security"/);
assert.match(settingsContent, /title="Subscription"/);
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
assert.match(settingsContent, /SchoolCalendarSection/);
assert.match(settingsContent, /HolidayCustodySection/);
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
const privacy = settingsContent.indexOf('title="Privacy & Security"');
const subscription = settingsContent.indexOf('title="Subscription"');
assert.ok(account < family);
assert.ok(family < communication);
assert.ok(communication < sage);
assert.ok(sage < schedule);
assert.ok(schedule < notifications);
assert.ok(notifications < privacy);
assert.ok(privacy < subscription);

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

const schoolUi = readFileSync(resolve("components/profile/school-calendar-section.tsx"), "utf8");
assert.match(schoolUi, /SettingsSubsection/);
assert.match(schoolUi, /\/api\/school-calendar/);
assert.doesNotMatch(schoolUi, /text-xs/);

const designDoc = readFileSync(resolve("docs/design-system.md"), "utf8");
assert.match(designDoc, /24px/);
assert.match(designDoc, /760px/);
assert.match(designDoc, /SettingsRow/);
assert.match(designDoc, /SettingsNav/);
assert.match(designDoc, /vertical tabs/);

console.log("settings design system tests passed");
