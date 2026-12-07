import fs from "node:fs";
import path from "node:path";
import * as webpush from "web-push";
import { config } from "./config.js";
import { db } from "./db/database.js";

// Chaves VAPID geradas uma vez e guardadas junto do banco.
const keyFile = path.join(path.dirname(config.databaseFile), "vapid.json");
let keys;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else if (fs.existsSync(keyFile)) {
  keys = JSON.parse(fs.readFileSync(keyFile, "utf8"));
} else {
  keys = webpush.generateVAPIDKeys();
  fs.writeFileSync(keyFile, JSON.stringify(keys), { mode: 0o600 });
}

const subject = config.appUrl.startsWith("https://") ? config.appUrl : "mailto:admin@localhost";
webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);

db.exec(`
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subscription TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

export const vapidPublicKey = keys.publicKey;

export function saveSubscription(userId, subscription) {
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return false;
  db.prepare(`
    INSERT INTO push_subscriptions (endpoint, user_id, subscription, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, subscription = excluded.subscription
  `).run(subscription.endpoint, userId, JSON.stringify(subscription), new Date().toISOString());
  return true;
}

export function removeSubscription(endpoint) {
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
}

export function sendPush(userIds, payload) {
  // Quem está em "não perturbe" não recebe notificação.
  userIds = userIds.filter((id) => {
    const row = db.prepare("SELECT status, dnd_until FROM users WHERE id = ?").get(id);
    if (!row || row.status !== "dnd") return true;
    return Boolean(row.dnd_until && row.dnd_until < new Date().toISOString());
  });
  if (!userIds.length) return;
  const rows = db.prepare(`SELECT * FROM push_subscriptions WHERE user_id IN (${userIds.map(() => "?").join(",")})`).all(...userIds);
  const body = JSON.stringify(payload);
  rows.forEach((row) => {
    webpush
      .sendNotification(JSON.parse(row.subscription), body, { TTL: 60 * 60 * 24, urgency: "high", topic: payload.tag?.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "") })
      .catch((error) => {
        // Inscrição expirada ou removida pelo navegador.
        if (error.statusCode === 404 || error.statusCode === 410) removeSubscription(row.endpoint);
      });
  });
}
