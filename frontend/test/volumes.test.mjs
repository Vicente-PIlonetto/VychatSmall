import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { getVolume, setVolume } = await import("../src/lib/volumes.js");

test("padrão é 100% e o valor fica guardado por pessoa", () => {
  assert.equal(getVolume("ana"), 1);
  setVolume("ana", 0.35);
  assert.equal(getVolume("ana"), 0.35);
  assert.equal(getVolume("bruno"), 1);
});

test("valores fora de 0..1 são limitados; lixo no armazenamento não quebra", () => {
  setVolume("x", 7);
  assert.equal(getVolume("x"), 1);
  setVolume("x", -2);
  assert.equal(getVolume("x"), 0);
  store.set("vychat_volumes", "{quebrado");
  assert.equal(getVolume("x"), 1);
});
