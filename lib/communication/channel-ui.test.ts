import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  activationRequiresConfirmation,
  automaticCheckingLabel,
  civilCommunicatorReadiness,
  civilCommunicatorStatusSummary,
  formatLocalSyncTime,
  gmailConnectionLabel,
  invitationLabel,
  participationLabel,
  platformAfterTabBrowse,
  platformForTab,
  presentCivilCommunicatorSenders,
  sameEmail,
  tabForPlatform,
  visibleFieldValue,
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
assert.equal(visibleFieldValue(""), "Not set");
assert.equal(visibleFieldValue("Kevin"), "Kevin");
assert.equal(gmailConnectionLabel("connected"), "Connected");
assert.equal(gmailConnectionLabel("expired"), "Reconnect needed");
assert.equal(gmailConnectionLabel(null), "Not connected");
assert.equal(automaticCheckingLabel(true), "On");
assert.equal(automaticCheckingLabel(false), "Off");
assert.match(
  civilCommunicatorStatusSummary({
    setupComplete: true,
    gmailConnected: true,
    registeredEmail: "parent@gmail.com",
    senderCount: 2,
  }),
  /Ready/
);

const defaultsOnly = presentCivilCommunicatorSenders([]);
assert.deepEqual(
  defaultsOnly.map((row) => row.email),
  ["response@cc-messaging.com", "no-reply@cc-messaging.com"]
);
assert.equal(defaultsOnly.every((row) => row.standard), true);

const preserved = presentCivilCommunicatorSenders([
  { id: "custom-1", email: "alerts@cc-messaging.example" },
  { id: "std-1", email: "response@cc-messaging.com" },
]);
assert.equal(preserved.some((row) => row.email === "alerts@cc-messaging.example" && row.standard === false), true);
assert.equal(preserved.filter((row) => row.standard).length, 2);

const channelsUi = readFileSync(resolve("components/settings/communication-channels.tsx"), "utf8");
assert.match(channelsUi, /MyVow/);
assert.match(channelsUi, /Civil Communicator/);
assert.match(channelsUi, /Activate Channel/);
assert.match(channelsUi, /activationRequiresConfirmation|Confirm/);
assert.match(channelsUi, /Authorized senders/);
assert.match(channelsUi, /Add Sender/);
assert.match(channelsUi, /Check Mail Now/);
assert.match(channelsUi, /max-w-\[720px\]/);
assert.match(channelsUi, /text-sm font-medium text-\[#2D3436\]/);
assert.match(channelsUi, /text-\[15px\] leading-5 text-\[#2D3436\]/);
assert.match(channelsUi, /Channel overview|ChannelOverview/);
assert.match(channelsUi, /title="Connection"/);
assert.match(channelsUi, /Automatic mail checking/);
assert.match(channelsUi, /Last successful check/);
assert.doesNotMatch(channelsUi, /This is your active channel/);
assert.doesNotMatch(channelsUi, /civilCommunicatorStatusSummary/);
assert.doesNotMatch(channelsUi, /text-xs text-\[#6B6B6B\]/);
assert.doesNotMatch(channelsUi, /justify-between sm:gap-4/);
const ccIndex = channelsUi.indexOf("visibleTab === \"civil_communicator\"");
const ccBlock = channelsUi.slice(ccIndex);
assert.ok(ccBlock.indexOf("Manage Connection") < ccBlock.indexOf("Authorized senders"));
assert.ok(ccBlock.indexOf("Check Mail Now") < ccBlock.indexOf("Authorized senders"));
assert.match(ccBlock, /channel\.lastError/);
assert.doesNotMatch(channelsUi, /Advanced Settings/);
assert.doesNotMatch(channelsUi, /Outgoing routing address/);
assert.doesNotMatch(channelsUi, /No synchronization errors/);
assert.doesNotMatch(channelsUi, /Mail checking continues on a schedule/);
assert.match(channelsUi, /civilCommunicatorReplyAddress: channel\?\.civilCommunicatorReplyAddress/);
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
