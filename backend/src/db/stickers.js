import { v4 as uuid } from "uuid";
import { db } from "./database.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS stickers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, url),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

export const STICKER_URL_RE = /^\/(stickers|stickers-pack)\/[\w.-]+\.(png|webp|gif|jpe?g)$/i;

export function listStickers(userId) {
  return db.prepare("SELECT id, url FROM stickers WHERE user_id = ? ORDER BY created_at DESC").all(userId);
}

export function saveSticker(userId, url) {
  if (!STICKER_URL_RE.test(url || "")) return { error: "Figurinha inválida." };
  const count = db.prepare("SELECT COUNT(*) AS count FROM stickers WHERE user_id = ?").get(userId).count;
  if (count >= 300) return { error: "Limite de 300 figurinhas salvas. Apague algumas antes." };
  db.prepare("INSERT OR IGNORE INTO stickers (id, user_id, url, created_at) VALUES (?, ?, ?, ?)").run(uuid(), userId, url, new Date().toISOString());
  return { sticker: db.prepare("SELECT id, url FROM stickers WHERE user_id = ? AND url = ?").get(userId, url) };
}

export function removeSticker(userId, id) {
  db.prepare("DELETE FROM stickers WHERE id = ? AND user_id = ?").run(id, userId);
  return { ok: true };
}
