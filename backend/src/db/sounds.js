import fs from "node:fs";
import { v4 as uuid } from "uuid";
import { db } from "./database.js";

/* Soundboard: sons curtos enviados pela turma, tocados por todos na chamada. */

export const MAX_SOUNDS = 60;
export const MAX_SOUND_BYTES = 512 * 1024;
export const AUDIO_TYPES = new Set(["audio/mpeg", "audio/mp3", "audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/webm", "audio/mp4", "audio/x-m4a", "audio/aac"]);

const publicSound = (row) => ({ id: row.id, name: row.name, emoji: row.emoji, uploadedBy: row.uploaded_by, createdAt: row.created_at });

export function listSounds() {
  return db.prepare("SELECT * FROM soundboard ORDER BY created_at").all().map(publicSound);
}

export function getSoundFile(id) {
  const row = db.prepare("SELECT path, mime_type FROM soundboard WHERE id = ?").get(id);
  return row ? { path: row.path, mimeType: row.mime_type } : null;
}

/** file: o objeto do multer já gravado em disco. Em qualquer recusa o arquivo é apagado. */
export function addSound(userId, { name, emoji }, file) {
  const reject = (error) => {
    if (file?.path) fs.rmSync(file.path, { force: true });
    return { error };
  };
  if (!file) return reject("Escolha um arquivo de áudio.");
  if (!AUDIO_TYPES.has(String(file.mimetype).toLowerCase())) return reject("O arquivo precisa ser de áudio (mp3, ogg, wav, m4a ou webm).");
  if (file.size > MAX_SOUND_BYTES) return reject("Som grande demais: até 512 KB.");
  const label = String(name || "").trim().slice(0, 24);
  if (!label) return reject("Dê um nome ao som.");
  if (db.prepare("SELECT COUNT(*) AS n FROM soundboard").get().n >= MAX_SOUNDS) return reject(`O soundboard já tem ${MAX_SOUNDS} sons. Apague algum antes.`);
  const icon = [...String(emoji || "").trim()].slice(0, 2).join("") || null;
  const id = uuid();
  const createdAt = new Date().toISOString();
  db.prepare("INSERT INTO soundboard (id, name, emoji, path, mime_type, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, label, icon, file.path, String(file.mimetype).toLowerCase(), userId, createdAt);
  return { sound: publicSound({ id, name: label, emoji: icon, uploaded_by: userId, created_at: createdAt }) };
}

export function deleteSound(id, user) {
  const row = db.prepare("SELECT * FROM soundboard WHERE id = ?").get(id);
  if (!row) return { error: "Som não encontrado.", status: 404 };
  if (row.uploaded_by !== user.id && user.role !== "admin") return { error: "Só quem enviou pode apagar.", status: 403 };
  db.prepare("DELETE FROM soundboard WHERE id = ?").run(id);
  fs.rmSync(row.path, { force: true });
  return { ok: true };
}

/** Limite de toques por pessoa: no máximo `max` a cada `windowMs`. */
export function createSoundThrottle({ windowMs = 10000, max = 4 } = {}) {
  const hits = new Map();
  return (userId, now = Date.now()) => {
    const recent = (hits.get(userId) || []).filter((time) => now - time < windowMs);
    if (recent.length >= max) {
      hits.set(userId, recent);
      return false;
    }
    recent.push(now);
    hits.set(userId, recent);
    return true;
  };
}
