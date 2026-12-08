import { v4 as uuid } from "uuid";
import { db } from "./database.js";
import { findUserById, insertMember, isMember } from "./repository.js";

/* Canais só de voz: abertos para todas as contas, sem mensagens. */

export function isVoiceChannel(conversationId) {
  return Boolean(db.prepare("SELECT 1 FROM conversations WHERE id = ? AND voice_only = 1").get(conversationId));
}

export function listChannels() {
  return db.prepare(`
    SELECT c.id, c.title, c.created_by, c.created_at, u.display_name AS created_by_name
    FROM conversations c JOIN users u ON u.id = c.created_by
    WHERE c.voice_only = 1
    ORDER BY c.created_at ASC
  `).all().map((row) => ({ id: row.id, title: row.title, createdBy: row.created_by, createdByName: row.created_by_name }));
}

export function createChannel(userId, title) {
  const name = String(title || "").trim().slice(0, 40);
  if (!name) return { error: "Dê um nome ao canal." };
  const id = uuid();
  db.transaction(() => {
    db.prepare("INSERT INTO conversations (id, type, title, created_by, created_at, voice_only) VALUES (?, 'group', ?, ?, ?, 1)")
      .run(id, name, userId, new Date().toISOString());
    insertMember(id, userId, "admin");
  })();
  return { channel: listChannels().find((item) => item.id === id) };
}

/** Garante que a pessoa participa do canal antes de entrar na sala. */
export function ensureChannelMember(channelId, userId) {
  if (!isVoiceChannel(channelId)) return false;
  const user = findUserById(userId);
  if (!user?.active) return false;
  if (!isMember(channelId, userId)) insertMember(channelId, userId);
  return true;
}

function canManage(channelId, user) {
  const row = db.prepare("SELECT created_by FROM conversations WHERE id = ? AND voice_only = 1").get(channelId);
  return row && (row.created_by === user.id || user.role === "admin");
}

export function renameChannel(channelId, user, title) {
  if (!canManage(channelId, user)) return null;
  const name = String(title || "").trim().slice(0, 40);
  if (!name) return { error: "Dê um nome ao canal." };
  db.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(name, channelId);
  return { ok: true };
}

export function deleteChannel(channelId, user) {
  if (!canManage(channelId, user)) return null;
  db.prepare("DELETE FROM conversations WHERE id = ?").run(channelId);
  return { ok: true };
}
