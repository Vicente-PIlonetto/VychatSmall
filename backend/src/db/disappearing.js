import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { NOT_EXPIRED, db } from "./database.js";
import { addSystemMessage, getConversation } from "./repository.js";

/* Mensagens temporárias: prazo por conversa. */

export const DISAPPEARING_OPTIONS = [3600, 86400, 604800, 7776000];

const LABELS = { 3600: "1 hora", 86400: "24 horas", 604800: "7 dias", 7776000: "90 dias" };

export function disappearingLabel(seconds) {
  return LABELS[seconds] || null;
}

/** Em grupo só admin muda; em conversa direta, qualquer um dos dois. */
export function setDisappearing(conversationId, userId, seconds) {
  const value = seconds === null || seconds === undefined || seconds === 0 ? null : Number(seconds);
  if (value !== null && !DISAPPEARING_OPTIONS.includes(value)) return { error: "Prazo inválido.", status: 400 };
  const conversation = getConversation(conversationId, userId);
  if (!conversation) return { error: "Conversa não encontrada.", status: 404 };
  if (conversation.type === "group" && conversation.myRole !== "admin") {
    return { error: "Só admins do grupo podem mudar as mensagens temporárias.", status: 403 };
  }
  if ((conversation.disappearingSeconds || null) === value) return { conversation, systemMessage: null };
  db.prepare("UPDATE conversations SET disappearing_seconds = ? WHERE id = ?").run(value, conversationId);
  const text = value ? `ativou mensagens temporárias: ${LABELS[value]}` : "desativou mensagens temporárias";
  const systemMessage = addSystemMessage(conversationId, userId, text);
  return { conversation: getConversation(conversationId, userId), systemMessage };
}

/* ── Varredura das vencidas ── */

export { NOT_EXPIRED };

/**
 * Apaga de verdade as mensagens vencidas (até 500 por chamada). A cascata do SQLite
 * leva anexos, edições, ocultas, reações, menções, fixadas e enquete; os arquivos
 * saem do disco depois do commit. Devolve os ids apagados por conversa.
 */
export function sweepExpired(now = new Date().toISOString()) {
  const rows = db.prepare("SELECT id, conversation_id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ? LIMIT 500").all(now);
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const marks = ids.map(() => "?").join(",");
  const files = db.prepare(`SELECT path FROM attachments WHERE message_id IN (${marks})`).all(...ids);
  db.transaction(() => {
    db.prepare(`UPDATE messages SET reply_to_message_id = NULL, reply_expired = 1 WHERE reply_to_message_id IN (${marks})`).run(...ids);
    db.prepare(`UPDATE tasks SET source_message_id = NULL WHERE source_message_id IN (${marks})`).run(...ids);
    db.prepare(`DELETE FROM messages WHERE id IN (${marks})`).run(...ids);
  })();
  files.forEach((file) => fs.rmSync(file.path, { force: true }));
  removePreviewImages(ids);
  const byConversation = new Map();
  rows.forEach((row) => {
    if (!byConversation.has(row.conversation_id)) byConversation.set(row.conversation_id, []);
    byConversation.get(row.conversation_id).push(row.id);
  });
  return [...byConversation].map(([conversationId, list]) => ({ conversationId, ids: list }));
}

export function previewDir() {
  return path.join(config.uploadDir, "previews");
}

/** Remove uploads/previews/<id>.* das mensagens indicadas. */
export function removePreviewImages(ids) {
  const dir = previewDir();
  if (!fs.existsSync(dir)) return;
  const wanted = new Set(ids);
  fs.readdirSync(dir).forEach((name) => {
    if (wanted.has(name.replace(/\.[^.]+$/, ""))) fs.rmSync(path.join(dir, name), { force: true });
  });
}
