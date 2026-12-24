import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PLAN_CATALOG, planById, planStatusLabel } from "@/lib/billing/plans";

assert.equal(PLAN_CATALOG.length, 3);
assert.equal(planById("plus").priceLabel, "$12.99 / month");
assert.equal(planById("pro").priceLabel, "$24.99 / month");
assert.equal(planById("standard").id, "plus");
assert.equal(planById("premium").id, "pro");
assert.equal(planById("free").priceMonthly, 0);
assert.equal(
  planStatusLabel({ status: "active", periodEnd: "2026-12-31T00:00:00.000Z", pilot: false }).startsWith("Active"),
  true
);

const settingsPage = readFileSync(resolve("app/(dashboard)/settings/page.tsx"), "utf8");
assert.doesNotMatch(settingsPage, /SubscriptionSection/);

const settingsUi = readFileSync(resolve("components/settings/settings-content.tsx"), "utf8");
assert.match(settingsUi, /SubscriptionSection/);
assert.doesNotMatch(settingsUi, /Upgrade to Plus/);
assert.doesNotMatch(settingsUi, /Expense tracking, exports, shared visibility/);
assert.doesNotMatch(settingsUi, /id="email_notifications"/);
assert.match(settingsUi, /CommunicationNotificationPreferences/);

const subscriptionUi = readFileSync(resolve("components/settings/subscription-section.tsx"), "utf8");
assert.match(subscriptionUi, /PLAN_CATALOG/);
assert.match(subscriptionUi, /Manage Subscription/);
assert.match(subscriptionUi, /Compare Plans|Upgrade Plan/);
assert.match(subscriptionUi, /SettingsRow/);
assert.match(subscriptionUi, /compareOpen/);
assert.doesNotMatch(subscriptionUi, /No paid subscription/);
assert.match(subscriptionUi, /\/api\/stripe\/create-checkout/);
assert.match(subscriptionUi, /\/api\/stripe\/portal/);
assert.doesNotMatch(subscriptionUi, /Plus — \$12\.99/);

console.log("billing plan tests passed");
