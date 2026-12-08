import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

let repo, work, extras, notify, db;
before(async () => {
  await setupTestEnv();
  ({ db } = await import("../src/db/database.js"));
  work = await import("../src/db/work.js");
  extras = await import("../src/db/extras.js");
  notify = await import("../src/notify.js");
});

async function threeInGroup() {
  const f = await fixtures();
  const third = f.repo.createUser({ username: `ter${Math.random().toString(36).slice(2, 7)}`, displayName: "Caio", password: "x12345" });
  db.prepare("INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").run(f.group.id, third.id, new Date().toISOString());
  return { ...f, third };
}

test("@todos num grupo menciona todos menos quem enviou", async () => {
  const { repo, admin, member, third, group } = await threeInGroup();
  const message = repo.createMessage({ conversationId: group.id, senderId: admin.id, content: "bora @todos jogar" });
  assert.deepEqual(work.saveMentions(message).sort(), [member.id, third.id].sort());
});

test("@todos em conversa direta não faz nada especial; @usuario funciona", async () => {
  const { repo, admin, member, direct } = await fixtures();
  const all = repo.createMessage({ conversationId: direct.id, senderId: admin.id, content: "oi @todos" });
  assert.deepEqual(work.saveMentions(all), []);
  const one = repo.createMessage({ conversationId: direct.id, senderId: admin.id, content: `ei @${member.username}` });
  assert.deepEqual(work.saveMentions(one), [member.id]);
});

test("nomes reservados não podem virar usuário", async () => {
  const repo = await import("../src/db/repository.js");
  assert.throws(() => repo.createUser({ username: "todos", displayName: "X", password: "x12345" }));
});

test("mensagem agendada sai com menção e push", async () => {
  const { admin, member, group } = await fixtures();
  const result = extras.scheduleMessage(group.id, admin.id, { content: `lembrete @${member.username}`, sendAt: new Date(Date.now() + 60000).toISOString() });
  db.prepare("UPDATE scheduled_messages SET send_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), result.scheduled.id);
  const emitted = [];
  const io = { in: () => ({ socketsJoin() {} }), to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
  const pushes = [];
  extras.dueScheduled().forEach((message) => notify.announceNewMessage(io, message, { push: (ids, body) => pushes.push({ ids, body }), preview: () => {} }));
  const event = emitted.find((item) => item.event === "message:new");
  assert.ok(event, "emitiu message:new");
  assert.equal(event.payload.mentions.length, 1);
  assert.ok(pushes.some((item) => item.ids.includes(member.id) && item.body.tag.startsWith("mention-")), "push de menção");
  assert.ok(pushes.some((item) => item.ids.includes(member.id) && item.body.tag === group.id), "push normal");
});

test("editar mensagem agendada: só o autor, horário no futuro", async () => {
  const { admin, member, group } = await fixtures();
  const { scheduled } = extras.scheduleMessage(group.id, admin.id, { content: "a", sendAt: new Date(Date.now() + 3600e3).toISOString() });
  const later = new Date(Date.now() + 7200e3).toISOString();
  assert.equal(extras.updateScheduled(scheduled.id, member.id, { content: "b", sendAt: later }), null);
  assert.ok(extras.updateScheduled(scheduled.id, admin.id, { content: "b", sendAt: new Date(Date.now() - 1000).toISOString() }).error);
  const ok = extras.updateScheduled(scheduled.id, admin.id, { content: " novo texto ", sendAt: later });
  assert.equal(ok.scheduled.content, "novo texto");
  assert.equal(extras.listScheduled(group.id, admin.id)[0].sendAt, later);
});
