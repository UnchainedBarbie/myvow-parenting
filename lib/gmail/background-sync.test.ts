import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GmailApiError, isGmailHistoryExpired, isTransientGmailError } from "@/lib/gmail/api";
import { cronRequestAuthorized } from "@/lib/gmail/cron-auth";
import { historyMessageRefs } from "@/lib/gmail/history";

assert.deepEqual(
  historyMessageRefs([
    {
      messagesAdded: [
        { message: { id: "m1", threadId: "t1" } },
        { message: { id: "m1", threadId: "t1" } },
        { message: { id: "m2", threadId: "t2" } },
      ],
    },
  ]),
  [
    { id: "m1", threadId: "t1" },
    { id: "m2", threadId: "t2" },
  ]
);
assert.deepEqual(historyMessageRefs(undefined), []);

assert.equal(isGmailHistoryExpired(new GmailApiError("not found", 404)), true);
assert.equal(isGmailHistoryExpired(new GmailApiError("rate", 429)), false);
assert.equal(isTransientGmailError(new GmailApiError("rate", 429)), true);
assert.equal(isTransientGmailError(new GmailApiError("down", 503)), true);
assert.equal(isTransientGmailError(new GmailApiError("bad", 400)), false);

assert.equal(cronRequestAuthorized("Bearer secret-1", "secret-1"), true);
assert.equal(cronRequestAuthorized("Bearer other", "secret-1"), false);
assert.equal(cronRequestAuthorized("Bearer secret-1", ""), false);
assert.equal(cronRequestAuthorized(null, "secret-1"), false);

const root = process.cwd();
const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as {
  crons?: unknown;
  schedules?: Record<string, { path?: string; schedule?: string; requestMethod?: string }>;
};
assert.equal(vercel.crons, undefined, "legacy Cron Jobs cannot deploy a sub-daily Hobby schedule");
assert.equal(vercel.schedules?.["gmail-sync"]?.path, "/api/cron/gmail-sync");
assert.equal(vercel.schedules?.["gmail-sync"]?.schedule, "*/15 * * * *");
assert.equal(vercel.schedules?.["gmail-sync"]?.requestMethod, "GET");
assert.equal(Object.keys(vercel.schedules ?? {}).length, 1);
assert.equal(vercel.schedules?.["communication-maintenance"], undefined);

const cronRoute = readFileSync(join(root, "app/api/cron/gmail-sync/route.ts"), "utf8");
assert.match(cronRoute, /cronRequestAuthorized/);
assert.match(cronRoute, /syncConnectedGmailAccounts/);
assert.equal(cronRoute.includes("gmail.send"), false);
assert.equal(/sendApproved|sendEmail\(/.test(cronRoute), false);

const sync = readFileSync(join(root, "lib/gmail/sync.ts"), "utf8");
assert.match(sync, /listHistoryMessageRefs/);
assert.match(sync, /announceImportedMessage/);
assert.match(sync, /syncGmailConnectionLocked/);
assert.equal(sync.includes("sendApprovedGmailMessage"), false);

const manual = readFileSync(join(root, "app/api/gmail/sync/route.ts"), "utf8");
assert.match(manual, /syncGmailConnectionLocked/);

const settings = readFileSync(join(root, "components/settings/communication-channels.tsx"), "utf8");
assert.match(settings, /Check Now/);
assert.match(settings, /Automatic mail checking/);
assert.match(settings, /\/api\/gmail\/sync/);
assert.equal(settings.includes("sendApprovedGmailMessage"), false);

console.log("gmail background sync tests passed");
