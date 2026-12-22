import assert from "node:assert/strict";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  civilCommunicatorSetupComplete,
  deriveActiveChannels,
  deriveConnectionStatus,
  plannedChannels,
  workingChannelLabel,
} from "@/lib/communication/channels";

assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.outstandingSummaries, false);
assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.incomingCommunications, true);
assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.connectionFailures, true);

assert.deepEqual(
  deriveActiveChannels({ gmailConnected: false, ingestEmail: "case@ingest.example" }),
  ["direct_myvow", "existing_ingest"]
);
assert.deepEqual(
  deriveActiveChannels({ gmailConnected: true, ingestEmail: "case@ingest.example" }),
  ["direct_myvow", "connected_gmail"]
);
assert.equal(workingChannelLabel("connected_gmail"), "Connected Gmail");
assert.equal(
  deriveConnectionStatus({
    migrationRequired: false,
    gmailStatus: "connected",
    lastError: "Gmail request failed",
  }),
  "sync_failed"
);
assert.equal(
  deriveConnectionStatus({
    migrationRequired: false,
    gmailStatus: "expired",
    lastError: null,
  }),
  "expired"
);
assert.equal(
  civilCommunicatorSetupComplete({
    confirmedSenderCount: 1,
    gmailConnected: true,
    lastSuccessfulSyncAt: null,
    platformSelected: true,
    registeredEmail: "parent@gmail.com",
    gmailAddress: "parent@gmail.com",
  }),
  false
);
assert.equal(
  civilCommunicatorSetupComplete({
    confirmedSenderCount: 1,
    gmailConnected: true,
    lastSuccessfulSyncAt: "2026-12-20T18:00:00.000Z",
    platformSelected: true,
    registeredEmail: "parent@gmail.com",
    gmailAddress: "parent@gmail.com",
  }),
  true
);
assert.equal(
  civilCommunicatorSetupComplete({
    confirmedSenderCount: 1,
    gmailConnected: true,
    lastSuccessfulSyncAt: "2026-12-20T18:00:00.000Z",
    platformSelected: true,
    registeredEmail: "registered@example.com",
    gmailAddress: "parent@gmail.com",
  }),
  false
);
assert.equal(plannedChannels()[0]?.available, false);
assert.match(plannedChannels()[0]?.reason ?? "", /not available yet/);

console.log("communication channel tests passed");
