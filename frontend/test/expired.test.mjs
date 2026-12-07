import { test } from "node:test";
import assert from "node:assert/strict";
import { applyExpired } from "../src/lib/expired.js";

test("remove as vencidas e limpa citações a elas", () => {
  const messages = [
    { id: "a", content: "senha" },
    { id: "b", content: "ok", replyTo: { id: "a", content: "senha", senderName: "Ana" } },
    { id: "c", content: "outra", replyTo: { id: "z", content: "fica" } }
  ];
  const out = applyExpired(messages, ["a"]);
  assert.deepEqual(out.map((m) => m.id), ["b", "c"]);
  assert.deepEqual(out[0].replyTo, { id: null, missing: true });
  assert.equal(out[1].replyTo.content, "fica");
});

test("lista de fixadas perde as vencidas", () => {
  assert.deepEqual(applyExpired([{ id: "a" }, { id: "p" }], ["a"]).map((m) => m.id), ["p"]);
});

import { expiredIds } from "../src/lib/expired.js";

test("expiredIds pega só as que já venceram pelo relógio", () => {
  const now = Date.parse("2026-12-07T20:00:00Z");
  const list = [
    { id: "a", expiresAt: "2026-12-07T19:59:59Z" },
    { id: "b", expiresAt: "2026-12-07T20:00:30Z" },
    { id: "c" }
  ];
  assert.deepEqual(expiredIds(list, now), ["a"]);
});
