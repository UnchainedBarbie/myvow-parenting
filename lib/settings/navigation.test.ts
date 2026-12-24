import assert from "node:assert/strict";
import {
  communicationSectionFromQuery,
  settingsHref,
  settingsTabFromQuery,
} from "@/lib/settings/navigation";

assert.equal(settingsTabFromQuery(null, null), "account");
assert.equal(settingsTabFromQuery("family", null), "family");
assert.equal(settingsTabFromQuery("sage", null), "sage");
assert.equal(settingsTabFromQuery("schedule", null), "schedule");
assert.equal(settingsTabFromQuery("privacy", null), "account");
assert.equal(settingsTabFromQuery("unknown", null), "account");
assert.equal(settingsTabFromQuery(null, "connected"), "communication");
assert.equal(settingsTabFromQuery("account", "connected"), "account");
assert.equal(communicationSectionFromQuery(null), "channels");
assert.equal(communicationSectionFromQuery("preferences"), "preferences");
assert.equal(communicationSectionFromQuery("channels"), "channels");
assert.equal(settingsHref("family"), "/settings?tab=family");
assert.equal(settingsHref("communication", { section: "preferences" }), "/settings?tab=communication&section=preferences");
assert.equal(settingsHref("communication", { section: "channels", gmail: "connected" }), "/settings?tab=communication&gmail=connected");

console.log("settings navigation tests passed");
