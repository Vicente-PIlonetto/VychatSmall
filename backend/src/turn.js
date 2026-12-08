import crypto from "node:crypto";

/*
 * Servidores ICE para as chamadas. Com TURN_SECRET + TURN_URLS no .env, cada usuário
 * recebe uma credencial temporária no formato "use-auth-secret" do coturn:
 * username = "<expira em (unix)>:<id>", credential = base64(HMAC-SHA1(segredo, username)).
 */

const STUN = { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] };

export function iceServersFor(userId, {
  secret = process.env.TURN_SECRET || "",
  urls = String(process.env.TURN_URLS || "").split(",").map((url) => url.trim()).filter(Boolean),
  ttlSeconds = 12 * 3600,
  now = Date.now()
} = {}) {
  if (!secret || !urls.length) return [STUN];
  const username = `${Math.floor(now / 1000) + ttlSeconds}:${userId}`;
  const credential = crypto.createHmac("sha1", secret).update(username).digest("base64");
  return [STUN, { urls, username, credential }];
}
