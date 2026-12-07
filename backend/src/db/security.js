import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { config } from "../config.js";
import { db, userPublic } from "./database.js";
import { createUser, findUserById, findUserByUsername, RESERVED_USERNAMES } from "./repository.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS invites (
    token TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    max_uses INTEGER NOT NULL DEFAULT 1,
    uses INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    expires_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_audit (
    id TEXT PRIMARY KEY,
    admin_id TEXT,
    action TEXT NOT NULL,
    target TEXT,
    details TEXT,
    created_at TEXT NOT NULL
  );
`);

const nowIso = () => new Date().toISOString();

/* ── Registro de ações ── */

export function audit(adminId, action, target = null, details = null) {
  db.prepare("INSERT INTO admin_audit (id, admin_id, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(uuid(), adminId, action, target, details ? String(details).slice(0, 300) : null, nowIso());
}

export function listAudit(limit = 200) {
  return db.prepare(`
    SELECT a.*, u.display_name AS admin_name FROM admin_audit a LEFT JOIN users u ON u.id = a.admin_id
    ORDER BY a.created_at DESC LIMIT ?
  `).all(limit).map((row) => ({
    id: row.id, adminName: row.admin_name || "Sistema", action: row.action, target: row.target, details: row.details, createdAt: row.created_at
  }));
}

/* ── Sessões e senha ── */

function bumpTokenVersion(userId) {
  db.prepare("UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = ?").run(userId);
  return findUserById(userId);
}

export function changeOwnPassword(userId, current, next) {
  const user = findUserById(userId);
  if (!user || !bcrypt.compareSync(current || "", user.password_hash)) return { error: "A senha atual não confere." };
  if (String(next || "").length < 6) return { error: "A nova senha precisa ter pelo menos 6 caracteres." };
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(next, 12), userId);
  return { user: bumpTokenVersion(userId) };
}

export function logoutOtherDevices(userId) {
  return { user: bumpTokenVersion(userId) };
}

/** Senha trocada pelo admin também derruba as sessões abertas da pessoa. */
export function revokeSessions(userId) {
  bumpTokenVersion(userId);
}

/* ── Convites ── */

export function createInvite(adminId, { role = "user", maxUses = 1, days = 7, note = "" }) {
  const token = crypto.randomBytes(18).toString("base64url");
  const expires = new Date(Date.now() + Math.min(Math.max(Number(days) || 7, 1), 90) * 864e5).toISOString();
  db.prepare("INSERT INTO invites (token, created_by, role, max_uses, note, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(token, adminId, role === "admin" ? "admin" : "user", Math.min(Math.max(Number(maxUses) || 1, 1), 100), String(note || "").slice(0, 80) || null, expires, nowIso());
  return inviteRow(token);
}

function inviteRow(token) {
  const row = db.prepare("SELECT * FROM invites WHERE token = ?").get(token);
  if (!row) return null;
  const expired = row.expires_at < nowIso();
  return {
    token: row.token,
    role: row.role,
    maxUses: row.max_uses,
    uses: row.uses,
    note: row.note,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    status: row.revoked ? "revoked" : expired ? "expired" : row.uses >= row.max_uses ? "used" : "active"
  };
}

export function listInvites() {
  return db.prepare("SELECT token FROM invites ORDER BY created_at DESC LIMIT 100").all().map((row) => inviteRow(row.token));
}

export function revokeInvite(token) {
  db.prepare("UPDATE invites SET revoked = 1 WHERE token = ?").run(token);
}

export function checkInvite(token) {
  const invite = inviteRow(token);
  return invite?.status === "active" ? invite : null;
}

export function acceptInvite(token, { username, displayName, password }) {
  const invite = checkInvite(token);
  if (!invite) return { error: "Este convite não é mais válido. Peça um novo ao administrador." };
  const name = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(name)) return { error: "O usuário deve ter de 3 a 30 letras, números, ponto, traço ou sublinhado, sem espaços." };
  if (String(password || "").length < 6) return { error: "A senha precisa ter pelo menos 6 caracteres." };
  if (findUserByUsername(name) || RESERVED_USERNAMES.includes(name)) return { error: "Esse nome de usuário já existe. Escolha outro." };
  let user;
  db.transaction(() => {
    user = createUser({ username: name, displayName: String(displayName || "").trim().slice(0, 40) || name, password, role: invite.role });
    db.prepare("UPDATE invites SET uses = uses + 1 WHERE token = ?").run(token);
  })();
  audit(null, "Conta criada por convite", user.displayName, `@${user.username}`);
  return { user: findUserById(user.id) };
}

/* ── Armazenamento ── */

function dirSize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
    }
  } catch {
    // pasta inexistente
  }
  return total;
}

export function storageReport() {
  const byUser = db.prepare(`
    SELECT u.id, u.display_name, u.username, COUNT(a.id) AS files, COALESCE(SUM(a.size), 0) AS bytes
    FROM attachments a JOIN messages m ON m.id = a.message_id JOIN users u ON u.id = m.sender_id
    GROUP BY u.id ORDER BY bytes DESC
  `).all().map((row) => ({ id: row.id, displayName: row.display_name, username: row.username, files: row.files, bytes: row.bytes }));
  const byKind = db.prepare(`
    SELECT CASE WHEN mime_type LIKE 'image/%' THEN 'Fotos' WHEN mime_type LIKE 'video/%' THEN 'Vídeos'
      WHEN mime_type LIKE 'audio/%' THEN 'Áudios' ELSE 'Documentos' END AS kind,
      COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes
    FROM attachments GROUP BY kind ORDER BY bytes DESC
  `).all();
  let disk = null;
  try {
    const stats = fs.statfsSync(config.uploadDir);
    disk = { free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize };
  } catch {
    // statfs indisponível
  }
  let database = 0;
  ["", "-wal"].forEach((suffix) => {
    try {
      database += fs.statSync(config.databaseFile + suffix).size;
    } catch {
      // sem arquivo
    }
  });
  return {
    uploadsBytes: dirSize(config.uploadDir),
    databaseBytes: database,
    byUser,
    byKind,
    disk
  };
}

export { userPublic };
