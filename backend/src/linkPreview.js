import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import dns from "node:dns";

/*
 * Buscador de prévias de link. Roda no servidor, que também hospeda outros serviços,
 * então nunca pode alcançar endereços internos: cada host é resolvido e validado
 * antes de conectar, a conexão usa exatamente o IP validado (sem DNS rebinding) e
 * cada redirecionamento passa pela mesma validação.
 */

const TIMEOUT_MS = 5000;
const MAX_HTML = 1024 * 1024;
const MAX_IMAGE = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const IMAGE_TYPES = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/avif": ".avif" };

const blocked = new net.BlockList();
[
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 4], ["240.0.0.0", 4]
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, "ipv4"));
[["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, "ipv6"));

export function isBlockedAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return true;
  if (family === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blocked.check(mapped[1], "ipv4");
    return blocked.check(ip, "ipv6");
  }
  return blocked.check(ip, "ipv4");
}

export function extractFirstUrl(text) {
  const match = String(text || "").match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const url = match[0].replace(/[.,;:!?)\]]+$/, "");
  try {
    const parsed = new URL(url);
    return parsed.hostname ? url : null;
  } catch {
    return null;
  }
}

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

const clean = (text, max) => {
  const value = decodeEntities(String(text || "")).replace(/\s+/g, " ").trim();
  return value ? value.slice(0, max) : null;
};

export function parseMeta(html, baseUrl) {
  const meta = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    if (key && content !== undefined && !(key in meta)) meta[key] = content;
  }
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const title = clean(meta["og:title"] || meta["twitter:title"] || titleTag, 200);
  const description = clean(meta["og:description"] || meta["twitter:description"] || meta.description, 300);
  if (!title && !description) return null;
  let imageUrl = null;
  const rawImage = meta["og:image"] || meta["og:image:url"] || meta["twitter:image"];
  if (rawImage) {
    try {
      const resolved = new URL(decodeEntities(rawImage.trim()), baseUrl);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") imageUrl = resolved.href;
    } catch {
      // imagem inválida: fica sem.
    }
  }
  return { title, description, imageUrl, siteName: clean(meta["og:site_name"], 100) };
}

async function resolveHost(hostname, options) {
  const bare = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) return [bare];
  if (options.resolve) return options.resolve(bare);
  const results = await dns.promises.lookup(bare, { all: true, verbatim: true });
  return results.map((item) => item.address);
}

/** Faz um GET seguindo redirecionamentos validados. Devolve { url, contentType, body } ou null. */
async function safeGet(startUrl, { maxBytes, accept, stopAt }, options = {}) {
  const deadline = Date.now() + TIMEOUT_MS;
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let url;
    try {
      url = new URL(current);
    } catch {
      return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    if (!options.anyPort && port !== 80 && port !== 443) return null;
    let addresses;
    try {
      addresses = await resolveHost(url.hostname, options);
    } catch {
      return null;
    }
    if (!addresses.length || addresses.some(isBlockedAddress)) return null;
    const address = addresses[0];
    const connectTo = options.connectMap?.[address] || address;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const result = await requestOnce(url, connectTo, port, remaining, { maxBytes, accept, stopAt });
    if (!result) return null;
    if (result.redirect) {
      current = new URL(result.redirect, url).href;
      continue;
    }
    return { url: url.href, contentType: result.contentType, body: result.body };
  }
  return null;
}

function requestOnce(url, connectTo, port, timeoutMs, { maxBytes, accept, stopAt }) {
  return new Promise((resolve) => {
    const lib = url.protocol === "https:" ? https : http;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const req = lib.request({
      host: connectTo,
      port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      servername: net.isIP(url.hostname) ? undefined : url.hostname,
      headers: {
        Host: url.host,
        "User-Agent": "VyChatPreview/1.0",
        Accept: accept === "html" ? "text/html,application/xhtml+xml" : "image/*",
        "Accept-Encoding": "identity"
      }
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        req.destroy();
        return finish({ redirect: res.headers.location });
      }
      const contentType = String(res.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      const okType = accept === "html" ? contentType === "text/html" || contentType === "application/xhtml+xml" : contentType in IMAGE_TYPES;
      if (status !== 200 || !okType) {
        req.destroy();
        return finish(null);
      }
      if (Number(res.headers["content-length"] || 0) > maxBytes) {
        req.destroy();
        return finish(null);
      }
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          req.destroy();
          return finish(null);
        }
        chunks.push(chunk);
        if (stopAt && chunk.toString("latin1").toLowerCase().includes(stopAt)) {
          req.destroy();
          finish({ contentType, body: Buffer.concat(chunks) });
        }
      });
      res.on("end", () => finish({ contentType, body: Buffer.concat(chunks) }));
      res.on("error", () => finish(null));
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);
    req.on("error", () => finish(null));
    req.end();
  });
}

/** Busca título, descrição e imagem de uma página. Nunca lança: devolve null em qualquer falha. */
export async function fetchPreview(url, options = {}) {
  try {
    const page = await safeGet(url, { maxBytes: MAX_HTML, accept: "html", stopAt: "</head>" }, options);
    if (!page) return null;
    const meta = parseMeta(page.body.toString("utf8"), page.url);
    if (!meta) return null;
    return { url, domain: new URL(url).hostname.replace(/^www\./, ""), ...meta };
  } catch {
    return null;
  }
}

/** Baixa a imagem para destBase + extensão. Devolve o caminho ou null. */
export async function downloadImage(url, destBase, options = {}) {
  try {
    const image = await safeGet(url, { maxBytes: MAX_IMAGE, accept: "image" }, options);
    if (!image || !image.body.length) return null;
    const target = destBase + IMAGE_TYPES[image.contentType];
    fs.writeFileSync(target, image.body);
    return target;
  } catch {
    return null;
  }
}
