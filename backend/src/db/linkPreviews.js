import fs from "node:fs";
import path from "node:path";
import { db } from "./database.js";
import { getMessage } from "./repository.js";
import { previewDir, removePreviewImages } from "./previewFiles.js";
import * as realFetcher from "../linkPreview.js";

/* Prévia de links nas mensagens: busca em segundo plano, cache e imagens por mensagem. */

db.exec(`
  CREATE TABLE IF NOT EXISTS link_preview_cache (
    url TEXT PRIMARY KEY,
    data TEXT,
    ok INTEGER NOT NULL,
    fetched_at TEXT NOT NULL
  );
`);

const OK_TTL_MS = 24 * 3600e3;
const FAIL_TTL_MS = 3600e3;

function readCache(url) {
  const row = db.prepare("SELECT * FROM link_preview_cache WHERE url = ?").get(url);
  if (!row) return undefined;
  const age = Date.now() - Date.parse(row.fetched_at);
  if (age > (row.ok ? OK_TTL_MS : FAIL_TTL_MS)) return undefined;
  return row.ok ? JSON.parse(row.data) : null;
}

function writeCache(url, meta) {
  db.prepare(`
    INSERT INTO link_preview_cache (url, data, ok, fetched_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET data = excluded.data, ok = excluded.ok, fetched_at = excluded.fetched_at
  `).run(url, meta ? JSON.stringify(meta) : null, meta ? 1 : 0, new Date().toISOString());
}

function currentState(messageId) {
  return db.prepare(`
    SELECT m.id, m.content, m.kind, m.deleted_at, m.expires_at, c.disappearing_seconds
    FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ?
  `).get(messageId);
}

const stillValid = (row, url) => row && row.kind === "text" && !row.deleted_at
  && (!row.expires_at || row.expires_at > new Date().toISOString())
  && realFetcher.extractFirstUrl(row.content) === url;

/**
 * Busca a prévia do primeiro link da mensagem e grava. Antes de gravar, confere que
 * a mensagem ainda existe e ainda tem o mesmo link (pode ter sido editada ou apagada).
 */
export async function attachPreview(messageId, { fetcher = realFetcher } = {}) {
  const row = currentState(messageId);
  if (!row || row.kind !== "text" || row.deleted_at) return null;
  const url = realFetcher.extractFirstUrl(row.content);
  if (!url) return null;
  // Conversa temporária: nada de cache, para o link não sobrar depois que a mensagem sumir.
  const useCache = !row.expires_at && !row.disappearing_seconds;
  let meta = useCache ? readCache(url) : undefined;
  if (meta === undefined) {
    meta = await fetcher.fetchPreview(url);
    if (useCache) writeCache(url, meta);
  }
  if (!meta || !stillValid(currentState(messageId), url)) return null;
  let image = false;
  if (meta.imageUrl) {
    fs.mkdirSync(previewDir(), { recursive: true });
    image = Boolean(await fetcher.downloadImage(meta.imageUrl, path.join(previewDir(), messageId)));
  }
  if (!stillValid(currentState(messageId), url)) {
    removePreviewImages([messageId]);
    return null;
  }
  const { imageUrl: _remote, ...data } = meta;
  db.prepare("UPDATE messages SET link_preview = ? WHERE id = ?").run(JSON.stringify({ ...data, image }), messageId);
  return getMessage(messageId);
}

/** Limpa a prévia (link removido na edição) e a imagem. */
export function clearPreview(messageId) {
  db.prepare("UPDATE messages SET link_preview = NULL WHERE id = ?").run(messageId);
  removePreviewImages([messageId]);
}

/** Remove imagens de prévia (com mais de 2 min) cuja mensagem não existe mais ou não tem prévia. */
export function sweepOrphanPreviews() {
  const dir = previewDir();
  if (!fs.existsSync(dir)) return 0;
  const has = db.prepare("SELECT 1 FROM messages WHERE id = ? AND link_preview IS NOT NULL");
  let removed = 0;
  fs.readdirSync(dir).forEach((name) => {
    const id = name.replace(/\.[^.]+$/, "");
    const file = path.join(dir, name);
    // Imagem recém-baixada: a prévia ainda pode estar sendo gravada.
    if (Date.now() - fs.statSync(file).mtimeMs < 2 * 60e3) return;
    if (!has.get(id)) {
      fs.rmSync(file, { force: true });
      removed += 1;
    }
  });
  return removed;
}
