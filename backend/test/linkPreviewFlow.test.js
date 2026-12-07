import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setupTestEnv, fixtures } from "./helpers.js";

let f, lp, d, dbh, calls;
const META = (url) => ({ url, domain: "exemplo.com", title: "Exemplo", description: "Desc", siteName: null, imageUrl: "https://exemplo.com/i.png" });
const fakeFetcher = (hook) => ({
  fetchPreview: async (url) => { calls += 1; if (hook) await hook(); return META(url); },
  downloadImage: async (_url, destBase) => { fs.writeFileSync(destBase + ".png", "img"); return destBase + ".png"; }
});
const previewFiles = (id) => {
  const dir = path.join(process.env.UPLOAD_DIR, "previews");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.startsWith(id)) : [];
};

before(async () => {
  await setupTestEnv();
  lp = await import("../src/db/linkPreviews.js");
  d = await import("../src/db/disappearing.js");
  dbh = (await import("../src/db/database.js")).db;
  f = await fixtures();
});

test("grava prévia e usa cache em conversa normal", async () => {
  calls = 0;
  const a = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "olha https://exemplo.com/x" });
  const b = f.repo.createMessage({ conversationId: f.group.id, senderId: f.member.id, content: "de novo https://exemplo.com/x" });
  const ua = await lp.attachPreview(a.id, { fetcher: fakeFetcher() });
  const ub = await lp.attachPreview(b.id, { fetcher: fakeFetcher() });
  assert.equal(calls, 1);
  assert.equal(ua.linkPreview.title, "Exemplo");
  assert.equal(ub.linkPreview.title, "Exemplo");
  assert.equal(ub.linkPreview.imageUrl, `/api/messages/${b.id}/preview-image`);
  assert.equal(previewFiles(b.id).length, 1);
});

test("conversa temporária não usa nem grava cache", async () => {
  calls = 0;
  d.setDisappearing(f.direct.id, f.admin.id, 3600);
  const url = "https://segredo.com/token";
  const a = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: url });
  const b = f.repo.createMessage({ conversationId: f.direct.id, senderId: f.admin.id, content: url });
  await lp.attachPreview(a.id, { fetcher: fakeFetcher() });
  await lp.attachPreview(b.id, { fetcher: fakeFetcher() });
  d.setDisappearing(f.direct.id, f.admin.id, null);
  assert.equal(calls, 2);
  assert.equal(dbh.prepare("SELECT COUNT(*) AS n FROM link_preview_cache WHERE url = ?").get(url).n, 0);
});

test("edição durante a busca não ressuscita prévia velha", async () => {
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "https://lento.com/a" });
  const hook = async () => { f.repo.editMessage({ messageId: m.id, userId: f.admin.id, content: "sem link agora" }); };
  const result = await lp.attachPreview(m.id, { fetcher: fakeFetcher(hook) });
  assert.equal(result, null);
  assert.equal(dbh.prepare("SELECT link_preview FROM messages WHERE id = ?").get(m.id).link_preview, null);
  assert.equal(previewFiles(m.id).length, 0);
});

test("mensagem sem link não gera prévia", async () => {
  calls = 0;
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "só texto" });
  assert.equal(await lp.attachPreview(m.id, { fetcher: fakeFetcher() }), null);
  assert.equal(calls, 0);
});

test("apagar para todos remove a prévia e a imagem", async () => {
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "https://apagar.com/" });
  await lp.attachPreview(m.id, { fetcher: fakeFetcher() });
  assert.equal(previewFiles(m.id).length, 1);
  f.repo.deleteMessage({ messageId: m.id, userId: f.admin.id, scope: "all" });
  assert.equal(dbh.prepare("SELECT link_preview FROM messages WHERE id = ?").get(m.id).link_preview, null);
  assert.equal(previewFiles(m.id).length, 0);
});

test("varredura apaga a imagem da prévia", async () => {
  const m = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "https://vence.com/" });
  await lp.attachPreview(m.id, { fetcher: fakeFetcher() });
  dbh.prepare("UPDATE messages SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(m.id);
  d.sweepExpired();
  assert.equal(previewFiles(m.id).length, 0);
});

test("imagem órfã é removida", async () => {
  const dir = path.join(process.env.UPLOAD_DIR, "previews");
  fs.mkdirSync(dir, { recursive: true });
  const orphan = path.join(dir, "00000000-0000-4000-8000-000000000000.png");
  fs.writeFileSync(orphan, "x");
  const old = new Date(Date.now() - 10 * 60e3);
  fs.utimesSync(orphan, old, old);
  const keep = f.repo.createMessage({ conversationId: f.group.id, senderId: f.admin.id, content: "https://fica.com/" });
  await lp.attachPreview(keep.id, { fetcher: fakeFetcher() });
  lp.sweepOrphanPreviews();
  assert.equal(fs.existsSync(orphan), false);
  assert.equal(previewFiles(keep.id).length, 1);
});

test("imagem recém-baixada ainda sem prévia gravada não é removida", async () => {
  const dir = path.join(process.env.UPLOAD_DIR, "previews");
  fs.mkdirSync(dir, { recursive: true });
  const fresh = path.join(dir, "11111111-1111-4111-8111-111111111111.png");
  fs.writeFileSync(fresh, "x");
  lp.sweepOrphanPreviews();
  assert.equal(fs.existsSync(fresh), true);
});
