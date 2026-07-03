import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { config } from "../config.js";

fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

export const db = new Database(config.databaseFile);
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

export function userPublic(row) {
  if (!row) return null;
  return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      role: row.role,
      active: Boolean(row.active),
      deletedAt: row.deleted_at,
      authProvider: row.auth_provider
  };
}

export function messagePublic(row) {
  if (!row) return null;
  const attachmentRows = db.prepare("SELECT * FROM attachments WHERE message_id = ?").all(row.id);
  const reply = row.reply_to_message_id
    ? db.prepare(`
        SELECT m.id, m.content, u.display_name AS sender_name
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.id = ?
      `).get(row.reply_to_message_id)
    : null;

  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    content: row.content,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    replyTo: reply
      ? { id: reply.id, content: reply.content, senderName: reply.sender_name }
      : row.reply_to_message_id
        ? { id: row.reply_to_message_id, missing: true }
        : null,
    attachments: attachmentRows.map((file) => ({
      id: file.id,
      originalName: file.original_name,
      mimeType: file.mime_type,
      size: file.size,
      url: `/api/files/${file.id}`,
      previewUrl: file.mime_type.startsWith("image/") || file.mime_type.startsWith("video/") ? `/api/files/${file.id}` : null
    }))
  };
}
