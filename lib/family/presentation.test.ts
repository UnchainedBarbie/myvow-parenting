import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  childAccessLabel,
  communicationPlatformLabel,
  familyInitials,
  formatChildAge,
  gradeLabel,
} from "@/lib/family/presentation";

assert.equal(familyInitials("Ashley"), "A");
assert.equal(familyInitials("Kevin Smith"), "KS");
assert.equal(gradeLabel("3"), "3rd Grade");
assert.equal(gradeLabel(""), null);
assert.equal(childAccessLabel({ pin_set_at: "2026-01-01", member_status: "active" }), "PIN access");
assert.equal(childAccessLabel({ invited_email: "kid@example.com", member_status: "invited" }), "Email invite sent");
assert.equal(communicationPlatformLabel("civil_communicator"), "Civil Communicator");
assert.match(formatChildAge("2018-06-01"), /year/);

const settingsUi = readFileSync(resolve("components/settings/settings-content.tsx"), "utf8");
assert.match(settingsUi, /FamilyManagement/);
assert.doesNotMatch(settingsUi, /<CoparentManagement/);

const profileUi = readFileSync(resolve("components/profile/profile-content.tsx"), "utf8");
assert.match(profileUi, /FamilyManagement/);
assert.doesNotMatch(profileUi, /<CoparentManagement/);
assert.doesNotMatch(profileUi, /Family Access Code subsection/);
assert.doesNotMatch(profileUi, /\/api\/children\/add/);
assert.doesNotMatch(profileUi, /\/api\/kids\/pin/);
assert.doesNotMatch(profileUi, /\/api\/family\/code/);
assert.doesNotMatch(profileUi, /handleAddChildSubmit/);

const familyUi = readFileSync(resolve("components/family/family-management.tsx"), "utf8");
assert.match(familyUi, /\/api\/children/);
assert.match(familyUi, /FamilyMemberRow/);
assert.match(familyUi, /Add Child/);
assert.match(familyUi, /Family access/);
assert.match(familyUi, /Show code/);
assert.match(familyUi, /For young kids/);
assert.match(familyUi, /For older kids with email/);
assert.match(familyUi, /kids-login/);
assert.match(familyUi, /Phone \(optional\)/);
assert.match(familyUi, /Minor — no account needed/);
assert.match(familyUi, /Sage tone/);
assert.doesNotMatch(familyUi, /<table/);
assert.doesNotMatch(familyUi, /Replace Co-parent/);

const coparentUi = readFileSync(resolve("components/settings/coparent-management.tsx"), "utf8");
assert.match(coparentUi, /Manage/);
assert.match(coparentUi, /Replace Co-parent/);
assert.doesNotMatch(coparentUi, /Correct report exclusion/);
const manageIndex = coparentUi.indexOf("Manage Co-parent");
assert.ok(manageIndex > 0);
assert.ok(coparentUi.indexOf("Replace Co-parent") > manageIndex);

console.log("family presentation tests passed");
