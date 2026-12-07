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
