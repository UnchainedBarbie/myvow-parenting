import assert from "node:assert/strict";
import { loginHref, safeAuthNext } from "@/lib/auth/safe-next";

assert.equal(safeAuthNext("/sage/session-1"), "/sage/session-1");
assert.equal(
  safeAuthNext("/sage/open?conversation_id=conv-1"),
  "/sage/open?conversation_id=conv-1"
);
assert.equal(safeAuthNext("/invite?token=abc"), "/invite?token=abc");
assert.equal(safeAuthNext("/settings"), "/settings");
assert.equal(safeAuthNext("https://evil.example/sage/session-1"), null);
assert.equal(safeAuthNext("//evil.example"), null);
assert.equal(safeAuthNext("/kids-calendar"), null);
assert.equal(safeAuthNext("/login"), null);
assert.equal(loginHref("/sage/session-1"), "/login?next=%2Fsage%2Fsession-1");
assert.equal(loginHref("https://evil.example"), "/login");

console.log("safe next tests passed");
