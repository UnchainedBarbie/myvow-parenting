import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  activationRequiresConfirmation,
  civilCommunicatorReadiness,
  formatLocalSyncTime,
  invitationLabel,
  participationLabel,
  platformAfterTabBrowse,
  platformForTab,
  sameEmail,
  tabForPlatform,
} from "@/lib/communication/channel-ui";

assert.equal(tabForPlatform("civil_communicator"), "civil_communicator");
assert.equal(tabForPlatform("direct_myvow"), "myvow");
assert.equal(tabForPlatform("ordinary_email"), "email");
assert.equal(platformForTab("myvow"), "direct_myvow");
assert.equal(platformForTab("email"), "ordinary_email");
assert.equal(platformForTab("civil_communicator"), "civil_communicator");

assert.equal(platformAfterTabBrowse("civil_communicator", "email"), "civil_communicator");
assert.equal(platformAfterTabBrowse("civil_communicator", "myvow"), "civil_communicator");
assert.equal(activationRequiresConfirmation("civil_communicator", "ordinary_email"), true);
assert.equal(activationRequiresConfirmation("civil_communicator", "civil_communicator"), false);

const local = formatLocalSyncTime("2026-12-22T20:06:39.000Z");
assert.notEqual(local, "2026-12-22T20:06:39.000Z");
assert.doesNotMatch(local, /T20:06:39/);
assert.equal(formatLocalSyncTime(null), "Not yet");

assert.equal(sameEmail("Parent@Gmail.com", "parent@gmail.com"), true);
assert.equal(sameEmail("parent@gmail.com", "other@gmail.com"), false);

const ready = civilCommunicatorReadiness({
  setupComplete: true,
  gmailConnected: true,
  registeredEmail: "parent@gmail.com",
  senderCount: 2,
});
assert.equal(ready.configuration, "Ready");
assert.match(ready.connection, /Gmail/);
assert.doesNotMatch(ready.connection, /authenticated|signed in to Civil Communicator/i);

assert.equal(participationLabel("external", false), "Does not use MyVow");
assert.equal(invitationLabel("external"), "No MyVow invitation");

const channelsUi = readFileSync(resolve("components/settings/communication-channels.tsx"), "utf8");
assert.match(channelsUi, /MyVow/);
assert.match(channelsUi, /Civil Communicator/);
assert.match(channelsUi, /Activate Channel/);
assert.match(channelsUi, /activationRequiresConfirmation|Confirm/);
assert.doesNotMatch(channelsUi, /CoparentManagement/);
assert.doesNotMatch(channelsUi, /Login email/);
assert.doesNotMatch(channelsUi, /Document forwarding/);
assert.doesNotMatch(channelsUi, /Notification email/);
assert.doesNotMatch(channelsUi, /domain is undecided/);
assert.doesNotMatch(channelsUi, /Pub\/Sub/);
assert.doesNotMatch(channelsUi, /savePlatform\(option\)/);

const familyUi = readFileSync(resolve("components/settings/coparent-management.tsx"), "utf8");
assert.doesNotMatch(familyUi, /Correct report exclusion/);

const reportsPage = readFileSync(resolve("app/(dashboard)/reports/page.tsx"), "utf8");
assert.match(reportsPage, /ReportExclusionCorrection/);

const documentsPage = readFileSync(resolve("app/(dashboard)/documents/page.tsx"), "utf8");
assert.match(documentsPage, /DocumentForwardingAddress/);

const settingsUi = readFileSync(resolve("components/settings/settings-content.tsx"), "utf8");
assert.match(settingsUi, /Login email/);
assert.match(settingsUi, /CommunicationNotificationPreferences/);

console.log("communication channel UI tests passed");
