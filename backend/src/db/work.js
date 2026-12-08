import fs from "node:fs";
import path from "node:path";
import { v4 as uuid } from "uuid";
import { NOT_EXPIRED, db, isExpired } from "./database.js";
import { addSystemMessage, createMessage, getMessage, isGroupAdmin, isMember, memberIdsOf } from "./repository.js";

/* Recursos de trabalho em grupo: menções, fixadas, biblioteca, busca, encaminhar. */

const nowIso = () => new Date().toISOString();
const VISIBLE = `
  NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = @userId)
  AND (cm.joined_at IS NULL OR m.created_at >= cm.joined_at)
  AND m.deleted_at IS NULL
  AND ${NOT_EXPIRED}
`;

/* ── Menções ── */

/** Registra @usuario do texto que sejam membros da conversa. Retorna os ids mencionados. */
export function saveMentions(message) {
  if (!message?.content || message.kind !== "text") return [];
  const usernames = [...new Set([...message.content.matchAll(/(^|[\s(])@([\w.-]{2,40})/g)].map((match) => match[2].toLowerCase()))];
  if (!usernames.length) return [];
  const members = memberIdsOf(message.conversationId);
  const isGroup = db.prepare("SELECT type FROM conversations WHERE id = ?").get(message.conversationId)?.type === "group";
  if (isGroup && usernames.some((name) => name === "todos" || name === "all")) {
    const everyone = members.filter((id) => id !== message.senderId);
    const insertAll = db.prepare("INSERT OR IGNORE INTO message_mentions (message_id, user_id) VALUES (?, ?)");
    everyone.forEach((id) => insertAll.run(message.id, id));
    return everyone;
  }
  const rows = db.prepare(`SELECT id, username FROM users WHERE lower(username) IN (${usernames.map(() => "?").join(",")}) AND deleted_at IS NULL`).all(...usernames);
  const ids = rows.filter((row) => members.includes(row.id) && row.id !== message.senderId).map((row) => row.id);
  const insert = db.prepare("INSERT OR IGNORE INTO message_mentions (message_id, user_id) VALUES (?, ?)");
  ids.forEach((id) => insert.run(message.id, id));
  return ids;
}

export function unreadMentions(conversationId, userId) {
  return db.prepare(`
    SELECT COUNT(*) AS count FROM message_mentions mm
    JOIN messages m ON m.id = mm.message_id
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = mm.user_id
    WHERE mm.user_id = ? AND m.conversation_id = ? AND m.deleted_at IS NULL AND m.created_at > COALESCE(cm.last_read_at, '')
  `).get(userId, conversationId).count;
}

/* ── Mensagens fixadas ── */

export const MAX_PINNED_MESSAGES = 3;

export function listPinnedMessages(conversationId) {
  return db.prepare(`
    SELECT p.message_id, p.pinned_by, p.pinned_at FROM pinned_messages p
    JOIN messages m ON m.id = p.message_id
    WHERE p.conversation_id = ? AND m.deleted_at IS NULL AND ${NOT_EXPIRED}
    ORDER BY p.pinned_at DESC
  `).all(conversationId).map((row) => ({ ...getMessage(row.message_id), pinnedBy: row.pinned_by, pinnedAt: row.pinned_at }));
}

export function pinMessage(messageId, userId, pinned) {
  const message = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!message || message.deleted_at || isExpired(message) || !isMember(message.conversation_id, userId)) return null;
  const conversation = db.prepare("SELECT type FROM conversations WHERE id = ?").get(message.conversation_id);
  // Em grupo, só admins fixam (como no WhatsApp com a opção padrão).
  if (conversation.type === "group" && !isGroupAdmin(message.conversation_id, userId)) return { error: "Só admins do grupo podem fixar mensagens." };
  if (pinned) {
    const count = db.prepare("SELECT COUNT(*) AS count FROM pinned_messages WHERE conversation_id = ?").get(message.conversation_id).count;
    if (count >= MAX_PINNED_MESSAGES) return { error: `Dá para fixar até ${MAX_PINNED_MESSAGES} mensagens. Desafixe uma antes.` };
    db.prepare("INSERT OR IGNORE INTO pinned_messages (conversation_id, message_id, pinned_by, pinned_at) VALUES (?, ?, ?, ?)").run(message.conversation_id, messageId, userId, nowIso());
    addSystemMessage(message.conversation_id, userId, "fixou uma mensagem");
  } else {
    db.prepare("DELETE FROM pinned_messages WHERE conversation_id = ? AND message_id = ?").run(message.conversation_id, messageId);
  }
  return { ok: true, conversationId: message.conversation_id };
}

/* ── Arquivos, mídia e links da conversa ── */

const URL_RE = /https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;

export function conversationLibrary(conversationId, userId, type, before = null, sender = null) {
  if (!isMember(conversationId, userId)) return null;
  // Cursor "data|id": várias fotos na mesma mensagem não somem na virada da página.
  const [beforeAt = null, beforeId = null] = before ? String(before).split("|") : [];
  const params = { conversationId, userId, before: beforeAt, beforeId: beforeId || null, sender: sender || null, limit: 60 };
  if (type === "links") {
    const rows = db.prepare(`
      SELECT m.id, m.rowid AS seq, m.content, m.created_at, m.sender_id, u.display_name AS sender_name
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
      WHERE m.conversation_id = @conversationId AND m.kind = 'text' AND m.content LIKE '%http%' AND ${VISIBLE}
        AND (@sender IS NULL OR m.sender_id = @sender)
        AND (@before IS NULL OR m.created_at < @before OR (m.created_at = @before AND @beforeId IS NOT NULL AND m.rowid < CAST(@beforeId AS INTEGER)))
      ORDER BY m.created_at DESC, m.rowid DESC LIMIT @limit
    `).all(params);
    return {
      items: rows.flatMap((row) => (row.content.match(URL_RE) || []).map((url) => ({
        messageId: row.id, url, createdAt: row.created_at, senderId: row.sender_id, senderName: row.sender_name
      }))),
      next: rows.length === params.limit ? `${rows[rows.length - 1].created_at}|${rows[rows.length - 1].seq}` : null
    };
  }
  const media = type === "media";
  const rows = db.prepare(`
    SELECT a.*, a.rowid AS seq, m.created_at AS message_created_at, m.id AS message_id, m.sender_id, u.display_name AS sender_name
    FROM attachments a
    JOIN messages m ON m.id = a.message_id
    JOIN users u ON u.id = m.sender_id
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
    WHERE m.conversation_id = @conversationId AND ${VISIBLE}
      AND ${media ? "(a.mime_type LIKE 'image/%' OR a.mime_type LIKE 'video/%')" : "NOT (a.mime_type LIKE 'image/%' OR a.mime_type LIKE 'video/%' OR a.mime_type LIKE 'audio/%')"}
      AND (@sender IS NULL OR m.sender_id = @sender)
      AND (@before IS NULL OR m.created_at < @before OR (m.created_at = @before AND @beforeId IS NOT NULL AND a.rowid < CAST(@beforeId AS INTEGER)))
    ORDER BY m.created_at DESC, a.rowid DESC LIMIT @limit
  `).all(params);
  return {
    items: rows.map((row) => ({
      id: row.id,
      messageId: row.message_id,
      originalName: row.original_name,
      mimeType: row.mime_type,
      size: row.size,
      kind: row.mime_type.startsWith("image/") ? "image" : row.mime_type.startsWith("video/") ? "video" : "file",
      url: `/api/files/${row.id}`,
      createdAt: row.message_created_at,
      senderId: row.sender_id,
      senderName: row.sender_name
    })),
    next: rows.length === params.limit ? `${rows[rows.length - 1].message_created_at}|${rows[rows.length - 1].seq}` : null
  };
}

/* ── Busca em todas as conversas ── */

export function searchMessages(userId, query) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const like = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  return db.prepare(`
    SELECT m.id, m.conversation_id, m.content, m.created_at, m.sender_id, u.display_name AS sender_name,
      c.type, c.title,
      (SELECT du.display_name FROM conversation_members dm JOIN users du ON du.id = dm.user_id
        WHERE dm.conversation_id = c.id AND dm.user_id != @userId LIMIT 1) AS peer_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    JOIN conversations c ON c.id = m.conversation_id AND COALESCE(c.voice_only, 0) = 0
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
    WHERE m.kind = 'text' AND ${VISIBLE}
      AND (m.content LIKE @like ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.original_name LIKE @like ESCAPE '\\'))
    ORDER BY m.created_at DESC
    LIMIT 60
  `).all({ userId, like }).map((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    conversationTitle: row.type === "group" ? row.title : row.peer_name,
    conversationType: row.type,
    senderId: row.sender_id,
    senderName: row.sender_name,
    content: row.content,
    createdAt: row.created_at
  }));
}

/* ── Janela de mensagens ao redor de uma mensagem antiga ── */

export function messagesAround(conversationId, userId, messageId) {
  const target = db.prepare(`SELECT m.created_at FROM messages m WHERE m.id = ? AND m.conversation_id = ? AND ${NOT_EXPIRED}`).get(messageId, conversationId);
  if (!target || !isMember(conversationId, userId)) return null;
  const older = db.prepare(`
    SELECT m.id FROM messages m
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
    WHERE m.conversation_id = @conversationId AND m.created_at < @at
      AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = @userId)
      AND (cm.joined_at IS NULL OR m.created_at >= cm.joined_at)
      AND ${NOT_EXPIRED}
    ORDER BY m.created_at DESC LIMIT 30
  `).all({ conversationId, userId, at: target.created_at });
  const newer = db.prepare(`
    SELECT m.id FROM messages m
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
    WHERE m.conversation_id = @conversationId AND m.created_at >= @at
      AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = @userId)
      AND ${NOT_EXPIRED}
    ORDER BY m.created_at ASC LIMIT 800
  `).all({ conversationId, userId, at: target.created_at });
  return {
    messages: [...older.reverse(), ...newer].map((row) => getMessage(row.id)),
    hasMore: older.length === 30
  };
}

/* ── Encaminhar ── */

export function forwardMessage(messageId, userId, conversationIds, uploadDir) {
  const source = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!source || source.deleted_at || source.expires_at || !isMember(source.conversation_id, userId) || !["text", "sticker"].includes(source.kind)) return null;
  const files = db.prepare("SELECT * FROM attachments WHERE message_id = ?").all(messageId);
  const created = [];
  [...new Set(conversationIds)].slice(0, 10).forEach((conversationId) => {
    if (!isMember(conversationId, userId)) return;
    // Cada cópia tem o próprio arquivo, para "apagar para todos" não afetar as outras conversas.
    const copies = files.map((file) => {
      const filename = `${Date.now()}-${uuid()}${path.extname(file.stored_name)}`;
      const target = path.join(uploadDir, filename);
      fs.copyFileSync(file.path, target);
      return { originalname: file.original_name, filename, mimetype: file.mime_type, size: file.size, path: target };
    });
    const message = createMessage({ conversationId, senderId: userId, content: source.content, kind: source.kind, attachments: copies });
    db.prepare("UPDATE messages SET forwarded = 1 WHERE id = ?").run(message.id);
    created.push(getMessage(message.id));
  });
  return created;
}
