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
