import { test } from "node:test";
import assert from "node:assert/strict";
import { seenLine } from "../src/lib/receipts.js";

const now = Date.parse("2026-12-07T20:30:00Z");
const t = (min) => new Date(now - min * 60000).toISOString();
const me = { id: "me", displayName: "Eu" };
const dm = (peer) => ({ type: "direct", members: [{ ...me, lastReadAt: t(0) }, { id: "b", displayName: "Bruno Lima", ...peer }] });
const msg = (id, sender, min, extra = {}) => ({ id, senderId: sender, createdAt: t(min), kind: "text", ...extra });

test("só aparece quando a última mensagem é minha", () => {
  assert.equal(seenLine([msg("1", "me", 5), msg("2", "b", 4)], dm({ lastReadAt: t(0) }), "me", now), null);
});

test("conversa a dois: enviada, entregue, visto há", () => {
  const msgs = [msg("1", "b", 10), msg("2", "me", 5)];
  assert.deepEqual(seenLine(msgs, dm({}), "me", now), { messageId: "2", text: "Enviada", seenBy: [] });
  assert.equal(seenLine(msgs, dm({ lastDeliveredAt: t(4) }), "me", now).text, "Entregue");
  assert.equal(seenLine(msgs, dm({ lastDeliveredAt: t(4), lastReadAt: t(3) }), "me", now).text, "Visto há 3 min");
  assert.equal(seenLine(msgs, dm({ lastReadAt: t(0.2) }), "me", now).text, "Visto agora");
  assert.equal(seenLine([msg("9", "me", 200)], dm({ lastReadAt: t(130) }), "me", now).text, "Visto há 2 h");
});

test("ignora mensagens de sistema, apagadas e pendentes no fim", () => {
  const msgs = [msg("1", "me", 5), msg("2", "me", 1, { kind: "system" }), msg("3", "me", 0, { pending: true })];
  assert.equal(seenLine(msgs, dm({ lastReadAt: t(2) }), "me", now).messageId, "1");
});

test("grupo: quem viu, ou todos", () => {
  const group = { type: "group", members: [me, { id: "b", displayName: "Bruno Lima", lastReadAt: t(1) }, { id: "c", displayName: "Carla Mendes", lastReadAt: t(1) }, { id: "d", displayName: "Diego Alves", lastDeliveredAt: t(1) }] };
  const msgs = [msg("1", "me", 5)];
  const line = seenLine(msgs, group, "me", now);
  assert.equal(line.text, "Visto por Bruno e Carla");
  assert.deepEqual(line.seenBy, ["b", "c"]);
  group.members[3].lastReadAt = t(0);
  assert.equal(seenLine(msgs, group, "me", now).text, "Visto por todos");
  group.members.forEach((m) => { if (m.id !== "me") { m.lastReadAt = null; m.lastDeliveredAt = t(0); } });
  assert.equal(seenLine(msgs, group, "me", now).text, "Entregue");
});

test("quem entrou depois da mensagem não conta", () => {
  const group = { type: "group", members: [me, { id: "b", displayName: "Bruno", lastReadAt: t(1) }, { id: "z", displayName: "Zé", joinedAt: t(2) }] };
  assert.equal(seenLine([msg("1", "me", 5)], group, "me", now).text, "Visto por todos");
});
