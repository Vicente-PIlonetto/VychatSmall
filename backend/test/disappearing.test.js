import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

let d, f;
before(async () => {
  await setupTestEnv();
  d = await import("../src/db/disappearing.js");
  f = await fixtures();
});

test("setDisappearing rejeita valor fora da lista", () => {
  assert.ok(d.setDisappearing(f.group.id, f.admin.id, 120).error);
});

test("membro comum de grupo não muda o prazo", () => {
  assert.equal(d.setDisappearing(f.group.id, f.member.id, 3600).status, 403);
});

test("admin de grupo muda o prazo e gera linha de sistema", () => {
  const result = d.setDisappearing(f.group.id, f.admin.id, 86400);
  assert.equal(result.error, undefined);
  assert.equal(f.repo.getConversation(f.group.id, f.admin.id).disappearingSeconds, 86400);
  assert.match(result.systemMessage.content, /24 horas/);
  d.setDisappearing(f.group.id, f.admin.id, null);
});

test("em conversa direta qualquer membro muda", () => {
  const result = d.setDisappearing(f.direct.id, f.member.id, 3600);
  assert.equal(result.error, undefined);
  assert.equal(f.repo.getConversation(f.direct.id, f.admin.id).disappearingSeconds, 3600);
  d.setDisappearing(f.direct.id, f.member.id, null);
});

test("createMessage preenche expires_at", () => {
  d.setDisappearing(f.direct.id, f.admin.id, 3600);
  const m = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: "oi" });
  assert.equal(Date.parse(m.expiresAt) - Date.parse(m.createdAt), 3600000);
  d.setDisappearing(f.direct.id, f.admin.id, null);
  const plain = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: "oi" });
  assert.equal(plain.expiresAt, null);
});

test("mudar o prazo não altera mensagens antigas", () => {
  d.setDisappearing(f.direct.id, f.admin.id, 3600);
  const m = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: "segredo" });
  d.setDisappearing(f.direct.id, f.admin.id, null);
  assert.equal(f.repo.getMessage(m.id).expiresAt, m.expiresAt);
});

/* ── Task 2: varredura e filtro ── */
import fs from "node:fs";
import path from "node:path";

const PAST = "2000-01-01T00:00:00.000Z";

async function db() {
  return (await import("../src/db/database.js")).db;
}

function expireNow(dbh, id) {
  dbh.prepare("UPDATE messages SET expires_at = ? WHERE id = ?").run(PAST, id);
}

function fakeUpload(name) {
  const dir = process.env.UPLOAD_DIR;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${name}`);
  fs.writeFileSync(file, "conteudo");
  return { originalname: name, filename: path.basename(file), mimetype: "image/png", size: 8, path: file };
}

test("varredura apaga mensagem, anexo no disco e linhas dependentes", async () => {
  const dbh = await db();
  const work = await import("../src/db/work.js");
  const upload = fakeUpload("foto.png");
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "texto", attachments: [upload] });
  f.repo.reactToMessage({ messageId: m.id, userId: f.member.id, emoji: "👍" });
  work.pinMessage(m.id, f.admin.id, true);
  f.repo.editMessage({ messageId: m.id, userId: f.admin.id, content: "texto editado" });
  expireNow(dbh, m.id);
  d.sweepExpired();
  assert.equal(f.repo.getMessage(m.id), null);
  assert.equal(fs.existsSync(upload.path), false);
  for (const table of ["attachments", "message_reactions", "pinned_messages", "message_edits"]) {
    assert.equal(dbh.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE message_id = ?`).get(m.id).n, 0, table);
  }
});

test("resposta a mensagem vencida fica com citação indisponível", async () => {
  const dbh = await db();
  const original = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "original" });
  const reply = f.repo.createMessage({ conversationId: f.group.id, senderId: f.member.id, content: "resposta", replyToMessageId: original.id });
  expireNow(dbh, original.id);
  d.sweepExpired();
  assert.deepEqual(f.repo.getMessage(reply.id).replyTo, { id: null, missing: true });
});

test("tarefa criada da mensagem sobrevive sem vínculo", async () => {
  const dbh = await db();
  const tasks = await import("../src/db/tasks.js");
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "fazer isso" });
  const created = tasks.createTask(f.group.id, f.admin.id, { title: "Fazer isso", sourceMessageId: m.id });
  const taskId = created.task?.id || created.id;
  dbh.prepare("UPDATE tasks SET source_message_id = ? WHERE id = ?").run(m.id, taskId);
  expireNow(dbh, m.id);
  d.sweepExpired();
  const row = dbh.prepare("SELECT source_message_id FROM tasks WHERE id = ?").get(taskId);
  assert.ok(row);
  assert.equal(row.source_message_id, null);
});

test("vencida some antes da varredura", async () => {
  const dbh = await db();
  const work = await import("../src/db/work.js");
  const upload = fakeUpload("doc.png");
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "palavrasecreta", attachments: [upload] });
  work.pinMessage(m.id, f.admin.id, true);
  expireNow(dbh, m.id);
  assert.equal(f.repo.listMessages(f.group.id, f.admin.id).messages.some((x) => x.id === m.id), false);
  assert.equal(work.searchMessages(f.admin.id, "palavrasecreta").length, 0);
  assert.equal(work.listPinnedMessages(f.group.id).some((x) => x.id === m.id), false);
  assert.equal(f.repo.getAttachment(m.attachments[0].id), undefined);
  const entry = f.repo.listConversationsForUser(f.admin.id).find((c) => c.id === f.group.id);
  assert.notEqual(entry.lastMessage?.id, m.id);
  d.sweepExpired();
});

test("encaminhar temporária é recusado", async () => {
  const work = await import("../src/db/work.js");
  d.setDisappearing(f.direct.id, f.admin.id, 3600);
  const m = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: "não encaminhe" });
  d.setDisappearing(f.direct.id, f.admin.id, null);
  assert.equal(work.forwardMessage(m.id, f.admin.id, [f.group.id], process.env.UPLOAD_DIR), null);
});

test("mensagem agendada herda o prazo ao ser enviada", async () => {
  const dbh = await db();
  const extras = await import("../src/db/extras.js");
  d.setDisappearing(f.direct.id, f.admin.id, 3600);
  const { scheduled } = extras.scheduleMessage(f.direct.id, f.admin.id, { content: "depois", sendAt: new Date(Date.now() + 3600e3).toISOString() });
  dbh.prepare("UPDATE scheduled_messages SET send_at = ? WHERE id = ?").run(PAST, scheduled.id);
  const sent = extras.dueScheduled();
  d.setDisappearing(f.direct.id, f.admin.id, null);
  assert.ok(sent[0].expiresAt);
});

/* ── Revisão final: caminhos que ainda mostravam mensagens vencidas ── */

test("messagesAround não devolve mensagem vencida", async () => {
  const dbh = await db();
  const work = await import("../src/db/work.js");
  const keep = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "fica" });
  const gone = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "senha around" });
  expireNow(dbh, gone.id);
  const page = work.messagesAround(f.group.id, f.admin.id, keep.id);
  assert.equal(page.messages.some((m) => m.content === "senha around"), false);
  assert.equal(work.messagesAround(f.group.id, f.admin.id, gone.id), null);
  d.sweepExpired();
});

test("citação de mensagem vencida fica indisponível antes da varredura", async () => {
  const dbh = await db();
  const original = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "senha citada" });
  const reply = f.repo.createMessage({ conversationId: f.group.id, senderId: f.member.id, content: "ok", replyToMessageId: original.id });
  expireNow(dbh, original.id);
  const listed = f.repo.listMessages(f.group.id, f.admin.id).messages.find((m) => m.id === reply.id);
  assert.equal(listed.replyTo.missing, true);
  assert.equal(JSON.stringify(listed.replyTo).includes("senha citada"), false);
  const late = f.repo.createMessage({ conversationId: f.group.id, senderId: f.member.id, content: "tarde", replyToMessageId: original.id });
  assert.equal(late.replyTo, null);
  d.sweepExpired();
});

test("mensagem vencida não pode ser editada, reagida, fixada nem votada", async () => {
  const dbh = await db();
  const work = await import("../src/db/work.js");
  const extras = await import("../src/db/extras.js");
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "vai vencer" });
  const poll = extras.createPoll(f.group.id, f.admin.id, { question: "Pergunta?", options: ["a", "b"] }).message;
  expireNow(dbh, m.id);
  expireNow(dbh, poll.id);
  assert.ok(!f.repo.editMessage({ messageId: m.id, userId: f.admin.id, content: "editada" })?.content);
  assert.equal(f.repo.reactToMessage({ messageId: m.id, userId: f.member.id, emoji: "👍" }), null);
  assert.ok(!work.pinMessage(m.id, f.admin.id, true)?.id);
  assert.equal(extras.votePoll(poll.id, f.member.id, [0]), null);
  d.sweepExpired();
});

test("prazos curtos (1 e 5 minutos) valem em conversa direta", () => {
  for (const [seconds, label] of [[60, "1 minuto"], [300, "5 minutos"]]) {
    const result = d.setDisappearing(f.direct.id, f.admin.id, seconds);
    assert.equal(result.error, undefined);
    assert.match(result.systemMessage.content, new RegExp(label));
  }
  d.setDisappearing(f.direct.id, f.admin.id, null);
});
