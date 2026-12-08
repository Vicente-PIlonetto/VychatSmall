import { v4 as uuid } from "uuid";
import { db, effectiveStatus, isExpired } from "./database.js";
import { createMessage, getMessage, isGroupAdmin, isMember, updateUser } from "./repository.js";

const nowIso = () => new Date().toISOString();

/* ── Status e não perturbe ── */

export const STATUSES = ["available", "away", "busy", "dnd"];

export function setStatus(userId, { status, text, minutes }) {
  if (!STATUSES.includes(status)) return { error: "Status inválido." };
  const until = status === "dnd" && Number(minutes) > 0 ? new Date(Date.now() + Number(minutes) * 60000).toISOString() : null;
  db.prepare("UPDATE users SET status = ?, status_text = ?, dnd_until = ? WHERE id = ?")
    .run(status, String(text || "").trim().slice(0, 80) || null, until, userId);
  return { user: updateUser(userId, {}) };
}

export function isDoNotDisturb(userId) {
  const row = db.prepare("SELECT status, status_text, dnd_until FROM users WHERE id = ?").get(userId);
  return row ? effectiveStatus(row).status === "dnd" : false;
}

/* ── Enquetes ── */

export function createPoll(conversationId, userId, { question, options, multi }) {
  if (!isMember(conversationId, userId)) return null;
  const q = String(question || "").trim().slice(0, 200);
  const opts = (Array.isArray(options) ? options : []).map((item) => String(item || "").trim().slice(0, 100)).filter(Boolean).slice(0, 12);
  if (!q) return { error: "Escreva a pergunta." };
  if (opts.length < 2) return { error: "A enquete precisa de pelo menos 2 opções." };
  let message;
  db.transaction(() => {
    message = createMessage({ conversationId, senderId: userId, content: q, kind: "text" });
    db.prepare("UPDATE messages SET kind = 'poll', ref_id = ? WHERE id = ?").run(multi ? "multi" : "single", message.id);
    const insert = db.prepare("INSERT INTO poll_options (message_id, idx, text) VALUES (?, ?, ?)");
    opts.forEach((text, idx) => insert.run(message.id, idx, text));
  })();
  return { message: getMessage(message.id) };
}

export function votePoll(messageId, userId, choices) {
  const message = db.prepare("SELECT * FROM messages WHERE id = ? AND kind = 'poll' AND deleted_at IS NULL").get(messageId);
  if (!message || isExpired(message) || !isMember(message.conversation_id, userId)) return null;
  const count = db.prepare("SELECT COUNT(*) AS count FROM poll_options WHERE message_id = ?").get(messageId).count;
  let picked = [...new Set((Array.isArray(choices) ? choices : []).map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < count))];
  if (message.ref_id !== "multi") picked = picked.slice(0, 1);
  db.transaction(() => {
    db.prepare("DELETE FROM poll_votes WHERE message_id = ? AND user_id = ?").run(messageId, userId);
    const insert = db.prepare("INSERT INTO poll_votes (message_id, user_id, idx) VALUES (?, ?, ?)");
    picked.forEach((idx) => insert.run(messageId, userId, idx));
  })();
  return { message: getMessage(messageId) };
}

/* ── Mensagens agendadas ── */

export function scheduleMessage(conversationId, userId, { content, sendAt }) {
  if (!isMember(conversationId, userId)) return null;
  const text = String(content || "").trim();
  const at = new Date(sendAt);
  if (!text) return { error: "Escreva a mensagem." };
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 30000) return { error: "Escolha um horário no futuro." };
  if (at.getTime() > Date.now() + 365 * 864e5) return { error: "Agende para no máximo 1 ano à frente." };
  const id = uuid();
  db.prepare("INSERT INTO scheduled_messages (id, conversation_id, sender_id, content, send_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, conversationId, userId, text.slice(0, 5000), at.toISOString(), nowIso());
  return { scheduled: { id, conversationId, content: text, sendAt: at.toISOString() } };
}

export function listScheduled(conversationId, userId) {
  return db.prepare("SELECT id, conversation_id, content, send_at FROM scheduled_messages WHERE conversation_id = ? AND sender_id = ? ORDER BY send_at")
    .all(conversationId, userId).map((row) => ({ id: row.id, conversationId: row.conversation_id, content: row.content, sendAt: row.send_at }));
}

export function updateScheduled(id, userId, { content, sendAt }) {
  const row = db.prepare("SELECT * FROM scheduled_messages WHERE id = ? AND sender_id = ?").get(id, userId);
  if (!row) return null;
  const text = String(content ?? row.content).trim();
  const at = new Date(sendAt ?? row.send_at);
  if (!text) return { error: "Escreva a mensagem." };
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 30000) return { error: "Escolha um horário no futuro." };
  if (at.getTime() > Date.now() + 365 * 864e5) return { error: "Agende para no máximo 1 ano à frente." };
  db.prepare("UPDATE scheduled_messages SET content = ?, send_at = ? WHERE id = ?").run(text.slice(0, 5000), at.toISOString(), id);
  return { scheduled: { id, conversationId: row.conversation_id, content: text.slice(0, 5000), sendAt: at.toISOString() } };
}

export function cancelScheduled(id, userId) {
  db.prepare("DELETE FROM scheduled_messages WHERE id = ? AND sender_id = ?").run(id, userId);
  return { ok: true };
}

/** Envia o que venceu. Retorna as mensagens criadas para o chamador emitir via socket. */
export function dueScheduled() {
  const rows = db.prepare("SELECT * FROM scheduled_messages WHERE send_at <= ? ORDER BY send_at LIMIT 50").all(nowIso());
  const sent = [];
  rows.forEach((row) => {
    db.prepare("DELETE FROM scheduled_messages WHERE id = ?").run(row.id);
    if (!isMember(row.conversation_id, row.sender_id)) return;
    sent.push(createMessage({ conversationId: row.conversation_id, senderId: row.sender_id, content: row.content }));
  });
  return sent;
}

/* ── Comissões: metas e comprovantes ── */

db.exec(`
  CREATE TABLE IF NOT EXISTS commission_goals (
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    month TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, user_id, month),
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
`);
try {
  db.prepare("ALTER TABLE commissions ADD COLUMN receipt_path TEXT").run();
  db.prepare("ALTER TABLE commissions ADD COLUMN receipt_name TEXT").run();
  db.prepare("ALTER TABLE commissions ADD COLUMN receipt_mime TEXT").run();
} catch {
  // colunas já existem
}

export function listGoals(conversationId, userId) {
  const admin = isGroupAdmin(conversationId, userId);
  return db.prepare(`SELECT user_id, month, amount_cents FROM commission_goals WHERE conversation_id = ? ${admin ? "" : "AND user_id = ?"}`)
    .all(...(admin ? [conversationId] : [conversationId, userId]))
    .map((row) => ({ userId: row.user_id, month: row.month, amountCents: row.amount_cents }));
}

export function setGoal(conversationId, adminId, { userId, month, amountCents }) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  if (!/^\d{4}-\d{2}$/.test(month || "") || !isMember(conversationId, userId)) return { error: "Dados da meta inválidos." };
  const amount = Math.round(Number(amountCents));
  if (!amount || amount <= 0) {
    db.prepare("DELETE FROM commission_goals WHERE conversation_id = ? AND user_id = ? AND month = ?").run(conversationId, userId, month);
  } else {
    db.prepare(`
      INSERT INTO commission_goals (conversation_id, user_id, month, amount_cents) VALUES (?, ?, ?, ?)
      ON CONFLICT(conversation_id, user_id, month) DO UPDATE SET amount_cents = excluded.amount_cents
    `).run(conversationId, userId, month, amount);
  }
  return { ok: true };
}

export function commissionRow(id) {
  return db.prepare("SELECT * FROM commissions WHERE id = ?").get(id);
}

export function attachReceipt(id, adminId, file) {
  const row = commissionRow(id);
  if (!row || !isGroupAdmin(row.conversation_id, adminId)) return null;
  db.prepare("UPDATE commissions SET receipt_path = ?, receipt_name = ?, receipt_mime = ? WHERE id = ?")
    .run(file.path, file.originalname, file.mimetype, id);
  return { ok: true, conversationId: row.conversation_id, previous: row.receipt_path };
}

export function canSeeReceipt(row, userId) {
  return row && (row.user_id === userId || isGroupAdmin(row.conversation_id, userId));
}
