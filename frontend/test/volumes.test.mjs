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

test("valores fora de 0..2 são limitados; lixo no armazenamento não quebra", () => {
  setVolume("x", 7);
  assert.equal(getVolume("x"), 2);
  setVolume("x", -2);
  assert.equal(getVolume("x"), 0);
  store.set("vychat_volumes", "{quebrado");
  assert.equal(getVolume("x"), 1);
});

const { volumePlan, MAX_VOLUME } = await import("../src/lib/volumes.js");

test("até 200%; acima de 100% usa amplificação e cala o elemento", () => {
  assert.equal(MAX_VOLUME, 2);
  setVolume("alto", 1.6);
  assert.equal(getVolume("alto"), 1.6);
  setVolume("alto", 9);
  assert.equal(getVolume("alto"), 2);
  assert.deepEqual(volumePlan(0.5, false, false), { elementVolume: 0.5, elementMuted: false, gain: null });
  assert.deepEqual(volumePlan(1.5, false, false), { elementVolume: 1, elementMuted: true, gain: 1.5 });
  assert.deepEqual(volumePlan(0.5, false, true), { elementVolume: 1, elementMuted: true, gain: 0.5 }, "depois de amplificar, continua pelo ganho");
  assert.deepEqual(volumePlan(1.5, true, true), { elementVolume: 1, elementMuted: true, gain: 0 }, "ensurdecido");
  assert.deepEqual(volumePlan(0.8, true, false), { elementVolume: 0.8, elementMuted: true, gain: null });
});

const { keyLabel } = await import("../src/lib/keys.js");
test("nome da tecla do push-to-talk", () => {
  assert.equal(keyLabel("KeyV"), "V");
  assert.equal(keyLabel("Digit4"), "4");
  assert.equal(keyLabel("Space"), "Espaço");
  assert.equal(keyLabel("F13"), "F13");
});
