import { test } from "node:test";
import assert from "node:assert/strict";
import { SHARE_PRESETS, presetById, displayConstraints, senderEncoding } from "../src/lib/shareQuality.js";

test("perfis com ids únicos e padrão equilibrado", () => {
  assert.deepEqual(SHARE_PRESETS.map((p) => p.id), ["text", "balanced", "smooth", "max", "saver"]);
  assert.equal(presetById("nao-existe").id, "balanced");
});

test("restrições de captura seguem o perfil e o som", () => {
  const c = displayConstraints("smooth", false);
  assert.deepEqual(c.video.frameRate, { ideal: 60, max: 60 });
  assert.equal(c.video.height.ideal, 720);
  assert.equal(c.audio, false);
  assert.equal(displayConstraints("text", true).audio, true);
});

test("taxa de envio dividida quando há muita gente (malha)", () => {
  assert.equal(senderEncoding("max", 1).maxBitrate, 6_000_000);
  assert.equal(senderEncoding("max", 4).maxBitrate, 3_000_000, "4 pessoas: metade, para caber no upload");
  assert.equal(senderEncoding("saver", 8).maxBitrate, 500_000, "nunca abaixo do piso");
  assert.equal(senderEncoding("smooth", 1).maxFramerate, 60);
});
