import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config.js";
import { migrate } from "./db/database.js";
import { apiRouter, schedulePreview } from "./routes/api.js";
import { adminApiRouter } from "./routes/admin.js";
import { attachSocket } from "./socket/index.js";
import { startReminders } from "./reminders.js";
import { dueScheduled } from "./db/extras.js";
import { sweepExpired } from "./db/disappearing.js";
import { sweepOrphanPreviews } from "./db/linkPreviews.js";
import { announceNewMessage } from "./notify.js";
import { dueGames } from "./db/games.js";
import { getMessage } from "./db/repository.js";
import { sendPush } from "./push.js";
import { dueLater } from "./db/personal.js";

migrate();

function createBaseApp() {
  const app = express();
  if (config.trustProxy) app.set("trust proxy", 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(helmet({ contentSecurityPolicy: false }));
  return app;
}

const app = createBaseApp();
const server = http.createServer(app);
const io = attachSocket(server);

app.use("/avatars", express.static(path.join(config.uploadDir, "avatars")));
app.use("/stickers", express.static(path.join(config.uploadDir, "stickers"), { maxAge: "30d", immutable: true }));
app.use("/api/admin", adminApiRouter());
app.use("/api", apiRouter(io));
app.get("/health", (_req, res) => res.json({ status: "ok" }));

if (fs.existsSync(config.frontendDist)) {
  app.use(express.static(config.frontendDist));
  app.get("*", (_req, res) => res.sendFile(path.join(config.frontendDist, "index.html")));
} else {
  app.get("*", (_req, res) => res.status(503).send("Frontend build não encontrado. Rode npm run build --prefix frontend."));
}

startReminders();

// Mensagens agendadas: confere a cada 15 s.
setInterval(() => {
  dueScheduled().forEach((message) => announceNewMessage(io, message, { preview: schedulePreview }));
  // "Bora jogar?": na hora marcada, avisa quem confirmou ou disse talvez.
  dueGames().forEach(({ messageId, conversationId, title, notify }) => {
    sendPush(notify, { title: `🎮 ${title}`, body: "Tá na hora! Bora entrar na chamada?", icon: "/icons/icon-192.png", tag: `game-${messageId}`, conversationId });
    notify.forEach((userId) => io.to(`user:${userId}`).emit("game:start", { messageId, conversationId, title }));
    const updated = getMessage(messageId);
    if (updated) io.to(conversationId).emit("message:updated", updated);
  });
  // "Pra depois": lembra a pessoa da mensagem marcada.
  dueLater().forEach(({ userId, item }) => {
    sendPush([userId], { title: "⏰ Pra depois", body: `${item.senderId === userId ? "Você" : item.senderName}: ${item.preview}`.slice(0, 180), icon: "/icons/icon-192.png", tag: `later-${item.id}`, conversationId: item.conversationId });
    io.to(`user:${userId}`).emit("later:due", item);
  });
}, 15000);

// Mensagens temporárias: apaga as vencidas a cada 15 s (há prazos de 1 minuto).
setInterval(() => {
  try {
    sweepExpired().forEach(({ conversationId, ids }) => io.to(conversationId).emit("message:expired", { conversationId, ids }));
    sweepOrphanPreviews();
  } catch (error) {
    console.error("Falha ao apagar mensagens temporárias:", error);
  }
}, 15000);

server.listen(config.port, config.host, () => {
  console.log(`VyChat Small rodando em http://${config.host}:${config.port}`);
});
