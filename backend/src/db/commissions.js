import { v4 as uuid } from "uuid";
import { db, userPublic } from "./database.js";
import { isGroupAdmin, isMember } from "./repository.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS commissions (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    ref_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid')),
    paid_at TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(created_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_commissions_conversation ON commissions(conversation_id, ref_date);
`);

const nowIso = () => new Date().toISOString();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isGroup(conversationId) {
  return Boolean(db.prepare("SELECT 1 FROM conversations WHERE id = ? AND type = 'group'").get(conversationId));
}

function rowPublic(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    user: userPublic(db.prepare("SELECT * FROM users WHERE id = ?").get(row.user_id)),
    amountCents: row.amount_cents,
    description: row.description,
    date: row.ref_date,
    status: row.status,
    paidAt: row.paid_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    receipt: row.receipt_path ? { name: row.receipt_name, mimeType: row.receipt_mime, url: `/api/commissions/${row.id}/receipt` } : null
  };
}

/** Admin do grupo vê todas; os demais só as próprias. */
export function listCommissions(conversationId, userId) {
  if (!isGroup(conversationId) || !isMember(conversationId, userId)) return null;
  const admin = isGroupAdmin(conversationId, userId);
  const rows = admin
    ? db.prepare("SELECT * FROM commissions WHERE conversation_id = ? ORDER BY ref_date DESC, created_at DESC").all(conversationId)
    : db.prepare("SELECT * FROM commissions WHERE conversation_id = ? AND user_id = ? ORDER BY ref_date DESC, created_at DESC").all(conversationId, userId);
  return { canEdit: admin, commissions: rows.map(rowPublic) };
}

function parsePayload(payload, current = {}) {
  const amount = payload.amountCents !== undefined ? Math.round(Number(payload.amountCents)) : current.amount_cents;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e11) return { error: "Informe um valor maior que zero." };
  const date = payload.date !== undefined ? payload.date : current.ref_date;
  if (!DATE_RE.test(date || "")) return { error: "Informe a data." };
  const status = ["pending", "paid"].includes(payload.status) ? payload.status : current.status || "pending";
  return {
    amount,
    date,
    status,
    description: payload.description !== undefined ? String(payload.description).trim().slice(0, 300) : current.description || "",
    userId: payload.userId !== undefined ? payload.userId : current.user_id
  };
}

export function createCommission(conversationId, adminId, payload) {
  if (!isGroup(conversationId) || !isGroupAdmin(conversationId, adminId)) return null;
  const data = parsePayload(payload);
  if (data.error) return data;
  if (!data.userId || !isMember(conversationId, data.userId)) return { error: "Escolha alguém que participa do grupo." };
  const id = uuid();
  const at = nowIso();
  db.prepare(`
    INSERT INTO commissions (id, conversation_id, user_id, amount_cents, description, ref_date, status, paid_at, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, conversationId, data.userId, data.amount, data.description, data.date, data.status, data.status === "paid" ? at : null, adminId, at, at);
  return { commission: rowPublic(db.prepare("SELECT * FROM commissions WHERE id = ?").get(id)) };
}

export function updateCommission(id, adminId, payload) {
  const current = db.prepare("SELECT * FROM commissions WHERE id = ?").get(id);
  if (!current || !isGroupAdmin(current.conversation_id, adminId)) return null;
  const data = parsePayload(payload, current);
  if (data.error) return data;
  if (!isMember(current.conversation_id, data.userId) && data.userId !== current.user_id) return { error: "Escolha alguém que participa do grupo." };
  const at = nowIso();
  db.prepare(`
    UPDATE commissions SET user_id = ?, amount_cents = ?, description = ?, ref_date = ?, status = ?,
      paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, ?) ELSE NULL END, updated_at = ?
    WHERE id = ?
  `).run(data.userId, data.amount, data.description, data.date, data.status, data.status, at, at, id);
  return { commission: rowPublic(db.prepare("SELECT * FROM commissions WHERE id = ?").get(id)) };
}

export function deleteCommission(id, adminId) {
  const current = db.prepare("SELECT * FROM commissions WHERE id = ?").get(id);
  if (!current || !isGroupAdmin(current.conversation_id, adminId)) return null;
  db.prepare("DELETE FROM commissions WHERE id = ?").run(id);
  return { ok: true, conversationId: current.conversation_id };
}
