import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setupTestEnv, fixtures } from "./helpers.js";

let db, work;
before(async () => {
  await setupTestEnv();
  ({ db } = await import("../src/db/database.js"));
  work = await import("../src/db/work.js");
});

// Depois da entrada dos membros (mensagens anteriores ficam escondidas de propósito).
const later = (minutes) => new Date(Date.now() + minutes * 60e3).toISOString();

function messageWithPhotos(conversationId, senderId, count, createdAt) {
  const id = randomUUID();
  db.prepare("INSERT INTO messages (id, conversation_id, sender_id, content, created_at, kind, forwarded, reply_expired) VALUES (?, ?, ?, '', ?, 'text', 0, 0)")
    .run(id, conversationId, senderId, createdAt);
  const insert = db.prepare("INSERT INTO attachments (id, message_id, original_name, stored_name, mime_type, size, path, created_at) VALUES (?, ?, ?, ?, 'image/jpeg', 10, ?, ?)");
  for (let i = 0; i < count; i += 1) insert.run(randomUUID(), id, `f${i}.jpg`, `f${i}.jpg`, `/x/f${i}.jpg`, createdAt);
  return id;
}

test("galeria pagina sem pular fotos da mesma mensagem", async () => {
  const { admin, group } = await fixtures();
  messageWithPhotos(group.id, admin.id, 70, later(20));
  messageWithPhotos(group.id, admin.id, 5, later(10));
  const first = work.conversationLibrary(group.id, admin.id, "media");
  assert.equal(first.items.length, 60);
  assert.ok(first.next, "tem próxima página");
  const second = work.conversationLibrary(group.id, admin.id, "media", first.next);
  const ids = new Set([...first.items, ...second.items].map((item) => item.id));
  assert.equal(ids.size, 75, "todas as fotos, sem repetir");
  assert.equal(second.next, null);
  const names = first.items.slice(0, 3).map((item) => item.originalName);
  assert.deepEqual(names, ["f69.jpg", "f68.jpg", "f67.jpg"], "dentro da mensagem, na ordem de envio (mais nova primeiro)");
});

test("galeria filtra por quem enviou", async () => {
  const { admin, member, group } = await fixtures();
  messageWithPhotos(group.id, admin.id, 3, later(30));
  messageWithPhotos(group.id, member.id, 2, later(40));
  const mine = work.conversationLibrary(group.id, admin.id, "media", null, member.id);
  assert.equal(mine.items.length, 2);
  assert.ok(mine.items.every((item) => item.senderId === member.id));
  assert.equal(work.conversationLibrary(group.id, admin.id, "media").items.length, 5);
});

test("galeria só para quem é da conversa", async () => {
  const { group } = await fixtures();
  const outsider = (await fixtures()).admin;
  assert.equal(work.conversationLibrary(group.id, outsider.id, "media"), null);
});
