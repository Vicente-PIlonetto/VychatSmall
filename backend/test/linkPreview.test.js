import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isBlockedAddress, extractFirstUrl, parseMeta, fetchPreview, downloadImage } from "../src/linkPreview.js";

let server, port, hits = [];
const PUBLIC_IP = "93.184.216.34";
before(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === "/ok") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end('<html><head><meta property="og:title" content="Título &amp; teste"><meta content="Descrição" name="description"><meta property="og:image" content="/img.png"></head></html>');
    }
    if (req.url === "/redirect") {
      res.writeHead(302, { location: `http://127.0.0.1:${port}/secreto` });
      return res.end();
    }
    if (req.url === "/secreto") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<title>segredo</title>"); }
    if (req.url === "/json") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"title":"x"}'); }
    if (req.url === "/huge") {
      res.writeHead(200, { "content-type": "text/html" });
      res.write("<html><head><title>grande</title>");
      const chunk = "x".repeat(64 * 1024);
      let sent = 0;
      const pump = () => { while (sent < 2 * 1024 * 1024) { sent += chunk.length; if (!res.write(chunk)) return res.once("drain", pump); } res.end(); };
      return pump();
    }
    if (req.url === "/img.png") { res.writeHead(200, { "content-type": "image/png" }); return res.end(Buffer.from([137, 80, 78, 71])); }
    res.writeHead(404); res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
});
after(() => server.close());

// Finge que "publico.test" é um IP público, mas conecta no servidor de teste.
const viaPublic = { resolve: async () => [PUBLIC_IP], connectMap: { [PUBLIC_IP]: "127.0.0.1" }, anyPort: true };

test("bloqueia endereços internos", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.0.10", "100.100.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1", "::"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111", "172.32.0.1", "100.128.0.1"]) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
});

test("extractFirstUrl", () => {
  assert.equal(extractFirstUrl("veja https://exemplo.com/a?b=1."), "https://exemplo.com/a?b=1");
  assert.equal(extractFirstUrl("(http://x.com/p)"), "http://x.com/p");
  assert.equal(extractFirstUrl("sem link"), null);
  assert.equal(extractFirstUrl("ftp://x.com"), null);
});

test("parseMeta lê og e cai para title", () => {
  const og = parseMeta('<meta property="og:title" content="Olá"><meta property="og:image" content="/i.png"><meta property="og:site_name" content="Site">', "https://ex.com/a/b");
  assert.equal(og.title, "Olá");
  assert.equal(og.imageUrl, "https://ex.com/i.png");
  assert.equal(og.siteName, "Site");
  const plain = parseMeta('<title>Página</title><meta name="description" content="Desc">', "https://ex.com/");
  assert.equal(plain.title, "Página");
  assert.equal(plain.description, "Desc");
  assert.equal(parseMeta(`<title>${"a".repeat(500)}</title>`, "https://ex.com/").title.length, 200);
  assert.equal(parseMeta("<p>nada</p>", "https://ex.com/"), null);
  assert.equal(parseMeta('<title>x</title><meta property="og:image" content="javascript:alert(1)">', "https://ex.com/").imageUrl, null);
});

test("busca prévia de site público", async () => {
  const p = await fetchPreview(`http://publico.test:${port}/ok`, viaPublic);
  assert.equal(p.title, "Título & teste");
  assert.equal(p.description, "Descrição");
  assert.equal(p.domain, "publico.test");
  assert.equal(p.imageUrl, `http://publico.test:${port}/img.png`);
});

test("recusa host que resolve para IP interno", async () => {
  assert.equal(await fetchPreview(`http://interno.test:${port}/ok`, { resolve: async () => ["127.0.0.1"], anyPort: true }), null);
});

test("recusa IP interno literal", async () => {
  assert.equal(await fetchPreview(`http://127.0.0.1:${port}/ok`, { anyPort: true }), null);
});

test("recusa redirecionamento para endereço interno", async () => {
  hits = [];
  assert.equal(await fetchPreview(`http://publico.test:${port}/redirect`, viaPublic), null);
  assert.deepEqual(hits, ["/redirect"]);
});

test("recusa porta fora de 80/443 por padrão", async () => {
  hits = [];
  assert.equal(await fetchPreview(`http://publico.test:${port}/ok`, { ...viaPublic, anyPort: false }), null);
  assert.deepEqual(hits, []);
});

test("respeita content-type e limite de 1 MB", async () => {
  assert.equal(await fetchPreview(`http://publico.test:${port}/json`, viaPublic), null);
  assert.equal(await fetchPreview(`http://publico.test:${port}/huge`, viaPublic), null);
});

test("downloadImage grava a imagem com extensão", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vychat-img-"));
  const saved = await downloadImage(`http://publico.test:${port}/img.png`, path.join(dir, "msg1"), viaPublic);
  assert.equal(saved, path.join(dir, "msg1.png"));
  assert.equal(fs.readFileSync(saved).length, 4);
  assert.equal(await downloadImage(`http://publico.test:${port}/ok`, path.join(dir, "msg2"), viaPublic), null);
});
