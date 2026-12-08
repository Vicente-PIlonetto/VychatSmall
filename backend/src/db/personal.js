import fs from "node:fs";
import { v4 as uuid } from "uuid";
import { db, isExpired } from "./database.js";
import { getMessage, isMember } from "./repository.js";
import { AUDIO_TYPES, MAX_SOUND_BYTES } from "./sounds.js";

const nowIso = () => new Date().toISOString();
const MAX_DRAFT = 4000;
const YEAR_MS = 366 * 24 * 3600e3;

/* ── Rascunhos: o que foi digitado e não enviado, igual em todos os aparelhos ── */

export function listDrafts(userId) {
  return db.prepare(`
    SELECT d.conversation_id AS conversationId, d.text, d.updated_at AS updatedAt
    FROM drafts d
    JOIN conversation_members cm ON cm.conversation_id = d.conversation_id AND cm.user_id = d.user_id
    WHERE d.user_id = ?
  `).all(userId);
}

/** Texto vazio apaga o rascunho. Retorna null se a pessoa não é da conversa. */
export function saveDraft(userId, conversationId, text) {
  if (!isMember(conversationId, userId)) return null;
  const value = String(text ?? "").slice(0, MAX_DRAFT);
  const updatedAt = nowIso();
  if (!value.trim()) {
    db.prepare("DELETE FROM drafts WHERE user_id = ? AND conversation_id = ?").run(userId, conversationId);
    return { conversationId, text: "", updatedAt };
  }
  db.prepare(`
    INSERT INTO drafts (user_id, conversation_id, text, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, conversation_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at
  `).run(userId, conversationId, value, updatedAt);
  return { conversationId, text: value, updatedAt };
}

/* ── "Pra depois": lembrar de uma mensagem num horário ── */

function preview(message) {
  if (!message) return "";
  if (message.kind === "sticker") return "Figurinha";
  if (message.content) return message.content.slice(0, 140);
  const kind = message.attachments?.[0]?.kind;
  return { image: "Foto", video: "Vídeo", audio: "Mensagem de voz" }[kind] || message.attachments?.[0]?.originalName || "Mensagem";
}

function laterPublic(row) {
  const message = getMessage(row.message_id);
  return {
    id: row.id,
    messageId: row.message_id,
    conversationId: row.conversation_id,
    remindAt: row.remind_at,
    firedAt: row.fired_at,
    senderId: message?.senderId || null,
    senderName: message?.senderName || "",
    preview: preview(message),
    gone: !message || Boolean(message.deletedAt)
  };
}

export function setLater(userId, messageId, at) {
  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!row || row.deleted_at || isExpired(row) || !isMember(row.conversation_id, userId)) return null;
  if (db.prepare("SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?").get(messageId, userId)) return null;
  const when = Date.parse(at);
  if (!Number.isFinite(when) || when < Date.now() + 30e3) return { error: "Escolha um horário no futuro." };
  if (when > Date.now() + YEAR_MS) return { error: "No máximo daqui a um ano." };
  const remindAt = new Date(when).toISOString();
  const existing = db.prepare("SELECT id FROM message_later WHERE user_id = ? AND message_id = ?").get(userId, messageId);
  const id = existing?.id || uuid();
  db.prepare(`
    INSERT INTO message_later (id, user_id, message_id, conversation_id, remind_at, created_at, fired_at)
    VALUES (@id, @userId, @messageId, @conversationId, @remindAt, @now, NULL)
    ON CONFLICT(user_id, message_id) DO UPDATE SET remind_at = excluded.remind_at, fired_at = NULL
  `).run({ id, userId, messageId, conversationId: row.conversation_id, remindAt, now: nowIso() });
  return { item: laterPublic(db.prepare("SELECT * FROM message_later WHERE id = ?").get(id)) };
}

export function cancelLater(userId, id) {
  return db.prepare("DELETE FROM message_later WHERE id = ? AND user_id = ?").run(id, userId).changes > 0;
}

/** Pendentes e os que já tocaram nos últimos 7 dias (para a lista "Pra depois"). */
export function listLater(userId) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600e3).toISOString();
  return db.prepare(`
    SELECT l.* FROM message_later l
    JOIN conversation_members cm ON cm.conversation_id = l.conversation_id AND cm.user_id = l.user_id
    WHERE l.user_id = ? AND (l.fired_at IS NULL OR l.fired_at >= ?)
    ORDER BY (l.fired_at IS NULL), l.remind_at
  `).all(userId, weekAgo).map(laterPublic).filter((item) => !item.gone);
}

/** Lembretes que venceram agora: marca como tocados e devolve para avisar. */
export function dueLater() {
  const now = nowIso();
  const rows = db.prepare("SELECT * FROM message_later WHERE fired_at IS NULL AND remind_at <= ?").all(now);
  if (!rows.length) return [];
  const mark = db.prepare("UPDATE message_later SET fired_at = ? WHERE id = ? AND fired_at IS NULL");
  return rows
    .filter((row) => mark.run(now, row.id).changes > 0)
    .map((row) => ({ userId: row.user_id, item: laterPublic({ ...row, fired_at: now }) }))
    .filter(({ item }) => !item.gone);
}

/* ── Som de notificação próprio (só a pessoa ouve, em todos os aparelhos dela) ── */

export function getNotifySound(userId) {
  const row = db.prepare("SELECT notify_sound_path, notify_sound_type, notify_sound_name, notify_sound_at FROM users WHERE id = ?").get(userId);
  if (!row?.notify_sound_path) return null;
  return { path: row.notify_sound_path, mimeType: row.notify_sound_type, name: row.notify_sound_name, updatedAt: row.notify_sound_at };
}

/** file: o objeto do multer já gravado. Em qualquer recusa o arquivo é apagado. */
export function setNotifySound(userId, file) {
  const reject = (error) => {
    if (file?.path) fs.rmSync(file.path, { force: true });
    return { error };
  };
  if (!file) return reject("Escolha um arquivo de áudio.");
  if (!AUDIO_TYPES.has(String(file.mimetype).toLowerCase())) return reject("O arquivo precisa ser de áudio (mp3, ogg, wav, m4a ou webm).");
  if (file.size > MAX_SOUND_BYTES) return reject("Som grande demais: até 512 KB.");
  const previous = getNotifySound(userId);
  const name = String(file.originalname || "som").replace(/\.[^.]+$/, "").slice(0, 40) || "som";
  const updatedAt = nowIso();
  db.prepare("UPDATE users SET notify_sound_path = ?, notify_sound_type = ?, notify_sound_name = ?, notify_sound_at = ? WHERE id = ?")
    .run(file.path, String(file.mimetype).toLowerCase(), name, updatedAt, userId);
  if (previous?.path && previous.path !== file.path) fs.rmSync(previous.path, { force: true });
  return { sound: { name, updatedAt } };
}

export function clearNotifySound(userId) {
  const previous = getNotifySound(userId);
  db.prepare("UPDATE users SET notify_sound_path = NULL, notify_sound_type = NULL, notify_sound_name = NULL, notify_sound_at = NULL WHERE id = ?").run(userId);
  if (previous?.path) fs.rmSync(previous.path, { force: true });
  return { ok: true };
}
