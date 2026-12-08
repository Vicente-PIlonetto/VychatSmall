import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

let db, personal;
before(async () => {
  await setupTestEnv();
  ({ db } = await import("../src/db/database.js"));
  personal = await import("../src/db/personal.js");
});

const inMinutes = (minutes) => new Date(Date.now() + minutes * 60e3).toISOString();

test("rascunho salva, atualiza e some quando fica vazio", async () => {
  const { admin, group } = await fixtures();
  personal.saveDraft(admin.id, group.id, "oi, tudo");
  personal.saveDraft(admin.id, group.id, "oi, tudo bem?");
  assert.deepEqual(personal.listDrafts(admin.id).map((draft) => draft.text), ["oi, tudo bem?"]);
  personal.saveDraft(admin.id, group.id, "   ");
  assert.deepEqual(personal.listDrafts(admin.id), []);
});

test("rascunho é de cada pessoa e só em conversa dela", async () => {
  const { admin, member, group } = await fixtures();
  personal.saveDraft(admin.id, group.id, "meu");
  assert.deepEqual(personal.listDrafts(member.id), []);
  const outsider = (await fixtures()).admin;
  assert.equal(personal.saveDraft(outsider.id, group.id, "intruso"), null);
});

test("pra depois: marca, remarca e toca uma vez só", async () => {
  const { repo, admin, member, group } = await fixtures();
  const message = repo.createMessage({ conversationId: group.id, senderId: member.id, content: "não esquece do relatório" });
  const first = personal.setLater(admin.id, message.id, inMinutes(60));
  assert.ok(first.item);
  const again = personal.setLater(admin.id, message.id, inMinutes(120));
  assert.equal(again.item.id, first.item.id, "remarcar não duplica");
  assert.equal(personal.listLater(admin.id).length, 1);

  db.prepare("UPDATE message_later SET remind_at = ? WHERE id = ?").run(inMinutes(-1), first.item.id);
  const due = personal.dueLater().filter(({ userId }) => userId === admin.id);
  assert.equal(due.length, 1);
  assert.equal(due[0].item.preview, "não esquece do relatório");
  assert.equal(due[0].item.senderName, "Beto");
  assert.equal(personal.dueLater().filter(({ userId }) => userId === admin.id).length, 0, "não toca de novo");
  assert.ok(personal.listLater(admin.id)[0].firedAt, "continua na lista como já lembrado");
});

test("pra depois: valida horário, dono e quem é da conversa", async () => {
  const { repo, admin, member, group } = await fixtures();
  const message = repo.createMessage({ conversationId: group.id, senderId: member.id, content: "x" });
  assert.ok(personal.setLater(admin.id, message.id, inMinutes(-5)).error);
  assert.ok(personal.setLater(admin.id, message.id, "ontem").error);
  assert.ok(personal.setLater(admin.id, message.id, inMinutes(60 * 24 * 400)).error);
  const outsider = (await fixtures()).admin;
  assert.equal(personal.setLater(outsider.id, message.id, inMinutes(60)), null);
  const { item } = personal.setLater(admin.id, message.id, inMinutes(60));
  assert.equal(personal.cancelLater(member.id, item.id), false, "outra pessoa não cancela");
  assert.equal(personal.cancelLater(admin.id, item.id), true);
  assert.deepEqual(personal.listLater(admin.id), []);
});

test("som de notificação: troca apaga o antigo, recusa o que não é áudio", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { admin } = await fixtures();
  const fake = (name, type, size = 100) => {
    const file = path.join(os.tmpdir(), `${Date.now()}-${Math.random()}-${name}`);
    fs.writeFileSync(file, Buffer.alloc(size));
    return { path: file, originalname: name, mimetype: type, size };
  };
  const first = fake("plim.mp3", "audio/mpeg");
  assert.equal(personal.setNotifySound(admin.id, first).sound.name, "plim");
  assert.equal(personal.getNotifySound(admin.id).path, first.path);

  const second = fake("ding.ogg", "audio/ogg");
  personal.setNotifySound(admin.id, second);
  assert.equal(fs.existsSync(first.path), false, "o arquivo antigo some");
  assert.equal(personal.getNotifySound(admin.id).mimeType, "audio/ogg");

  const image = fake("foto.png", "image/png");
  assert.ok(personal.setNotifySound(admin.id, image).error);
  assert.equal(fs.existsSync(image.path), false, "recusado também é apagado");
  assert.equal(personal.getNotifySound(admin.id).path, second.path, "continua o anterior");

  const huge = fake("grande.mp3", "audio/mpeg", 600 * 1024);
  assert.ok(personal.setNotifySound(admin.id, huge).error);

  personal.clearNotifySound(admin.id);
  assert.equal(personal.getNotifySound(admin.id), null);
  assert.equal(fs.existsSync(second.path), false);
});
