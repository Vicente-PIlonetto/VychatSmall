import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { config } from "../config.js";

fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

export const db = new Database(config.databaseFile);

// Mensagem temporária que já venceu não aparece em lugar nenhum, mesmo antes da varredura.
/** Mensagem temporária já vencida (ainda não varrida). */
export const isExpired = (row) => Boolean(row?.expires_at && row.expires_at <= new Date().toISOString());

export const NOT_EXPIRED = "(m.expires_at IS NULL OR m.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

export function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      active INTEGER NOT NULL DEFAULT 1,
      auth_provider TEXT NOT NULL DEFAULT 'local',
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('direct', 'group')),
      title TEXT,
      avatar_url TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      PRIMARY KEY (conversation_id, user_id),
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS group_join_requests (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      decided_at TEXT,
      decided_by TEXT,
      UNIQUE(conversation_id, user_id),
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(decided_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      reply_to_message_id TEXT,
      edited_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(sender_id) REFERENCES users(id),
      FOREIGN KEY(reply_to_message_id) REFERENCES messages(id)
    );

    CREATE TABLE IF NOT EXISTS message_edits (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      previous_content TEXT NOT NULL,
      edited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );
  `);

  try {
    db.prepare("ALTER TABLE conversations ADD COLUMN avatar_url TEXT").run();
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }
  try {
    db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT").run();
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }
  try {
    db.prepare("ALTER TABLE users ADD COLUMN deleted_at TEXT").run();
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }
  try {
    db.prepare("ALTER TABLE conversation_members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'").run();
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }
  [
    ["users", "about TEXT"],
    ["users", "last_seen_at TEXT"],
    ["messages", "deleted_at TEXT"],
    ["messages", "kind TEXT NOT NULL DEFAULT 'text'"],
    ["conversation_members", "last_read_at TEXT"],
    ["conversation_members", "last_delivered_at TEXT"],
    ["conversation_members", "pinned_at TEXT"],
    ["conversation_members", "joined_at TEXT"],
    ["conversations", "description TEXT"],
    ["messages", "ref_id TEXT"],
    ["conversations", "voice_only INTEGER NOT NULL DEFAULT 0"],
    ["messages", "forwarded INTEGER NOT NULL DEFAULT 0"],
    ["users", "status TEXT NOT NULL DEFAULT 'available'"],
    ["users", "status_text TEXT"],
    ["users", "dnd_until TEXT"],
    ["users", "token_version INTEGER NOT NULL DEFAULT 0"],
    ["conversations", "disappearing_seconds INTEGER"],
    ["messages", "expires_at TEXT"],
    ["messages", "reply_expired INTEGER NOT NULL DEFAULT 0"],
    ["messages", "link_preview TEXT"],
    ["users", "color TEXT"],
    ["users", "cover_url TEXT"],
    ["users", "notify_sound_path TEXT"],
    ["users", "notify_sound_type TEXT"],
    ["users", "notify_sound_name TEXT"],
    ["users", "notify_sound_at TEXT"]
  ].forEach(([table, column]) => addColumn(table, column));
  // Ferramentas de trabalho: ao criar a coluna, liga onde já há pendências ou comissões.
  const hadWorkTools = db.prepare("SELECT 1 FROM pragma_table_info('conversations') WHERE name = 'work_tools'").get();
  addColumn("conversations", "work_tools INTEGER NOT NULL DEFAULT 0");
  if (!hadWorkTools) backfillWorkTools();
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_expires ON messages(expires_at) WHERE expires_at IS NOT NULL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS message_hidden (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      assignee_id TEXT,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'doing', 'done')),
      source_message_id TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      completed_by TEXT,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(assignee_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY(created_by) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_conversation ON tasks(conversation_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);

    CREATE TABLE IF NOT EXISTS message_mentions (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pinned_messages (
      conversation_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      pinned_by TEXT NOT NULL,
      pinned_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, message_id),
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS poll_options (
      message_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (message_id, idx),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS poll_votes (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, idx),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS game_invites (
      message_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      slots INTEGER,
      notified INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_game_invites_due ON game_invites(notified, starts_at);
    CREATE TABLE IF NOT EXISTS game_answers (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      answer TEXT NOT NULL CHECK (answer IN ('yes', 'maybe', 'no')),
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS soundboard (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      emoji TEXT,
      path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scheduled_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL,
      send_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS drafts (
      user_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      text TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, conversation_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS message_later (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      remind_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      fired_at TEXT,
      UNIQUE (user_id, message_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_message_later_due ON message_later(fired_at, remind_at);
  `);

  // Colunas de tabelas criadas no bloco acima.
  addColumn("tasks", "checklist TEXT NOT NULL DEFAULT '[]'");

  // Datas antigas eram gravadas como "YYYY-MM-DD HH:MM:SS" (UTC sem fuso); padroniza para ISO 8601.
  const toIso = (table, column) => db.prepare(`
    UPDATE ${table}
    SET ${column} = replace(${column}, ' ', 'T') || '.000Z'
    WHERE ${column} IS NOT NULL AND ${column} NOT LIKE '%Z'
  `).run();
  toIso("messages", "created_at");
  toIso("messages", "edited_at");
  toIso("conversations", "created_at");
  toIso("group_join_requests", "created_at");
  toIso("message_edits", "edited_at");

  const now = new Date().toISOString();
  db.prepare("UPDATE conversation_members SET last_read_at = ? WHERE last_read_at IS NULL").run(now);
  db.prepare("UPDATE conversation_members SET last_delivered_at = ? WHERE last_delivered_at IS NULL").run(now);

  db.prepare(`
    UPDATE conversation_members
    SET role = 'admin'
    WHERE (conversation_id, user_id) IN (
      SELECT id, created_by FROM conversations WHERE type = 'group'
    )
  `).run();

  const admin = db.prepare("SELECT id FROM users WHERE username = ?").get(config.adminUsername);
  if (!admin) {
    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, role)
      VALUES (@id, @username, @display_name, @password_hash, 'admin')
    `).run({
      id: uuid(),
      username: config.adminUsername,
      display_name: "Administrador",
      password_hash: bcrypt.hashSync(config.adminPassword, 12)
    });
  }

  if (config.seedDemoUsers) {
    [
      { username: "usuario1", display_name: "Usuario Teste 1", password: "123456" },
      { username: "usuario2", display_name: "Usuario Teste 2", password: "123456" }
    ].forEach((seed) => {
      const exists = db.prepare("SELECT id FROM users WHERE username = ?").get(seed.username);
      if (!exists) {
        db.prepare(`
          INSERT INTO users (id, username, display_name, password_hash, role)
          VALUES (@id, @username, @display_name, @password_hash, 'user')
        `).run({
          id: uuid(),
          username: seed.username,
          display_name: seed.display_name,
          password_hash: bcrypt.hashSync(seed.password, 12)
        });
      }
    });
  }
}

/** Liga as ferramentas de trabalho nas conversas que já têm pendências ou comissões. */
export function backfillWorkTools() {
  const sources = ["tasks", "commissions"]
    .filter((table) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table))
    .map((table) => `SELECT conversation_id FROM ${table}`);
  if (sources.length) db.prepare(`UPDATE conversations SET work_tools = 1 WHERE id IN (${sources.join(" UNION ")})`).run();
}

function addColumn(table, definition) {
  try {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${definition}`).run();
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }
}

export function userPublic(row) {
  if (!row) return null;
  return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      color: row.color || null,
      coverUrl: row.cover_url || null,
      about: row.about || "",
      lastSeenAt: row.last_seen_at || null,
      ...effectiveStatus(row),
      role: row.role,
      active: Boolean(row.active),
      deletedAt: row.deleted_at,
      authProvider: row.auth_provider
  };
}

/** Status com expiração: "não perturbe" com prazo volta a disponível sozinho. */
export function effectiveStatus(row) {
  const expired = row.dnd_until && row.dnd_until < new Date().toISOString();
  const status = expired ? "available" : row.status || "available";
  return { status, statusText: expired ? "" : row.status_text || "", dndUntil: expired ? null : row.dnd_until || null };
}

export function attachmentKind(mimeType = "") {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "file";
}

function pollPublic(messageId, settings) {
  const options = db.prepare("SELECT idx, text FROM poll_options WHERE message_id = ? ORDER BY idx").all(messageId);
  const votes = db.prepare("SELECT user_id, idx FROM poll_votes WHERE message_id = ?").all(messageId);
  return {
    multi: settings === "multi",
    options: options.map((option) => ({ text: option.text, votes: votes.filter((vote) => vote.idx === option.idx).map((vote) => vote.user_id) }))
  };
}

function gamePublic(messageId) {
  const invite = db.prepare("SELECT title, starts_at, slots FROM game_invites WHERE message_id = ?").get(messageId);
  if (!invite) return null;
  const answers = db.prepare("SELECT user_id, answer FROM game_answers WHERE message_id = ?").all(messageId);
  const pick = (kind) => answers.filter((row) => row.answer === kind).map((row) => row.user_id);
  return { title: invite.title, startsAt: invite.starts_at, slots: invite.slots, yes: pick("yes"), maybe: pick("maybe"), no: pick("no") };
}

function previewPublic(messageId, raw) {
  try {
    const { image, ...data } = JSON.parse(raw);
    return { ...data, imageUrl: image ? `/api/messages/${messageId}/preview-image` : null };
  } catch {
    return null;
  }
}

export function messagePublic(row) {
  if (!row) return null;
  const deleted = Boolean(row.deleted_at);
  const attachmentRows = deleted ? [] : db.prepare("SELECT * FROM attachments WHERE message_id = ?").all(row.id);
  const reactions = deleted ? [] : db.prepare("SELECT user_id, emoji FROM message_reactions WHERE message_id = ? ORDER BY created_at").all(row.id);
  const reply = row.reply_to_message_id
    ? db.prepare(`
        SELECT m.id, m.content, m.sender_id, m.deleted_at, m.kind, u.display_name AS sender_name,
          (SELECT mime_type FROM attachments a WHERE a.message_id = m.id LIMIT 1) AS mime_type,
          (SELECT id FROM attachments a WHERE a.message_id = m.id LIMIT 1) AS attachment_id
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.id = ? AND ${NOT_EXPIRED}
      `).get(row.reply_to_message_id)
    : null;

  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    kind: row.kind || "text",
    refId: row.ref_id || null,
    forwarded: Boolean(row.forwarded),
    poll: row.kind === "poll" && !deleted ? pollPublic(row.id, row.ref_id) : null,
    game: row.kind === "game" && !deleted ? gamePublic(row.id) : null,
    mentions: deleted ? [] : db.prepare(`
      SELECT u.id, u.username, u.display_name FROM message_mentions mm JOIN users u ON u.id = mm.user_id WHERE mm.message_id = ?
    `).all(row.id).map((user) => ({ id: user.id, username: user.username, displayName: user.display_name })),
    content: deleted ? "" : row.content,
    createdAt: row.created_at,
    expiresAt: row.expires_at || null,
    linkPreview: !deleted && row.link_preview ? previewPublic(row.id, row.link_preview) : null,
    editedAt: row.edited_at,
    deletedAt: row.deleted_at || null,
    reactions: reactions.map((item) => ({ userId: item.user_id, emoji: item.emoji })),
    replyTo: reply
      ? {
          id: reply.id,
          senderId: reply.sender_id,
          senderName: reply.sender_name,
          content: reply.deleted_at || reply.kind === "sticker" ? "" : reply.content,
          deleted: Boolean(reply.deleted_at),
          kind: reply.kind,
          sticker: reply.kind === "sticker" && !reply.deleted_at ? reply.content : null,
          thumbUrl: !reply.deleted_at && reply.mime_type && /^image\/(png|jpe?g|gif|webp|avif)/.test(reply.mime_type) ? `/api/files/${reply.attachment_id}` : null,
          attachmentKind: reply.mime_type && !reply.deleted_at ? attachmentKind(reply.mime_type) : null
        }
      : row.reply_to_message_id
        ? { id: row.reply_to_message_id, missing: true }
        : row.reply_expired
          ? { id: null, missing: true }
          : null,
    attachments: attachmentRows.map((file) => ({
      id: file.id,
      originalName: file.original_name,
      mimeType: file.mime_type,
      size: file.size,
      kind: attachmentKind(file.mime_type),
      url: `/api/files/${file.id}`,
      previewUrl: file.mime_type.startsWith("image/") || file.mime_type.startsWith("video/") ? `/api/files/${file.id}` : null
    }))
  };
}
