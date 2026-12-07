import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setupTestEnv, fixtures } from "./helpers.js";

let sounds, dir;
before(async () => {
  ({ dir } = await setupTestEnv());
  sounds = await import("../src/db/sounds.js");
});

function tempAudio(name = "a.mp3") {
  const file = path.join(dir, `${Math.random()}-${name}`);
  fs.writeFileSync(file, "ID3fake");
  return { path: file, mimetype: "audio/mpeg", size: 7, originalname: name };
}

test("adiciona, lista e apaga (só quem enviou ou admin)", async () => {
  const { admin, member } = await fixtures();
  const added = sounds.addSound(member.id, { name: "  bruh  ", emoji: "💀" }, tempAudio());
  assert.equal(added.sound.name, "bruh");
  assert.ok(sounds.listSounds().some((sound) => sound.id === added.sound.id));
  const file = sounds.getSoundFile(added.sound.id);
  assert.ok(fs.existsSync(file.path));
  assert.equal(sounds.deleteSound(added.sound.id, { id: admin.id, role: "user" }).status, 403);
  assert.ok(sounds.deleteSound(added.sound.id, { id: member.id, role: "user" }).ok);
  assert.ok(!fs.existsSync(file.path), "arquivo some do disco");
});

test("recusa arquivo que não é áudio e nome vazio", async () => {
  const { member } = await fixtures();
  const bad = { ...tempAudio("x.html"), mimetype: "text/html" };
  assert.ok(sounds.addSound(member.id, { name: "x" }, bad).error);
  assert.ok(!fs.existsSync(bad.path), "arquivo recusado é apagado");
  assert.ok(sounds.addSound(member.id, { name: "   " }, tempAudio()).error);
});

test("limite de toques por pessoa", () => {
  const gate = sounds.createSoundThrottle({ windowMs: 10000, max: 3 });
  const now = 1000;
  assert.deepEqual([gate("u", now), gate("u", now + 1), gate("u", now + 2), gate("u", now + 3)], [true, true, true, false]);
  assert.equal(gate("u", now + 10001), true);
  assert.equal(gate("outro", now + 3), true);
});
