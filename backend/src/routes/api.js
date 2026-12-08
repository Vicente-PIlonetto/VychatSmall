import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { config } from "../config.js";
import { authenticate, signToken } from "../middleware/auth.js";
import { inviteLimiter, loginLimiter } from "../middleware/rateLimit.js";
import { detachUser, syncConversation } from "../socket/index.js";
import { removeSubscription, saveSubscription, sendPush, vapidPublicKey } from "../push.js";
import { createTask, deleteTask, listMyTasks, listTasks, updateTask } from "../db/tasks.js";
import { createChannel, deleteChannel, listChannels, renameChannel } from "../db/channels.js";
import { STICKER_URL_RE, listStickers, removeSticker, saveSticker } from "../db/stickers.js";
import { attachReceipt, canSeeReceipt, cancelScheduled, updateScheduled, commissionRow, createPoll, listGoals, listScheduled, scheduleMessage, setGoal, setStatus, votePoll } from "../db/extras.js";
import { acceptInvite, changeOwnPassword, checkInvite, logoutOtherDevices } from "../db/security.js";
import { setDisappearing } from "../db/disappearing.js";
import { iceServersFor } from "../turn.js";
import { announceNewMessage } from "../notify.js";
import { answerGame, createGameInvite } from "../db/games.js";
import { MAX_SOUND_BYTES, addSound, deleteSound, getSoundFile, listSounds } from "../db/sounds.js";
import { setWorkTools } from "../db/workTools.js";
import { attachPreview, clearPreview } from "../db/linkPreviews.js";
import { previewImagePath } from "../db/previewFiles.js";
import { extractFirstUrl } from "../linkPreview.js";
import { cancelLater, clearNotifySound, getNotifySound, listDrafts, listLater, saveDraft, setLater, setNotifySound } from "../db/personal.js";
import { conversationLibrary, forwardMessage, listPinnedMessages, messagesAround, pinMessage, searchMessages } from "../db/work.js";
import { createCommission, deleteCommission, listCommissions, updateCommission } from "../db/commissions.js";
import {
  addGroupMembers,
  cancelGroupJoin,
  createConversation,
  createMessage,
  decideGroupJoinRequest,
  deleteGroup,
  deleteMessage,
  editMessage,
  ensureDirectConversation,
  findUserByUsername,
  getAttachment,
  getConversation,
  getMessage,
  isMember,
  leaveGroup,
  listConversationsForUser,
  listDiscoverableGroups,
  listGroupJoinRequests,
  listMessages,
  listUsers,
  listUsersOutsideGroup,
  memberIdsOf,
  reactToMessage,
  removeGroupMember,
  requestGroupJoin,
  setGroupMemberRole,
  setPinned,
  updateGroup,
  updateUser,
  userPublic
} from "../db/repository.js";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    // multer entrega o nome em latin1; converte para UTF-8 para preservar acentos.
    file.originalname = Buffer.from(file.originalname, "latin1").toString("utf8");
    cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname)}`);
  }
});

export const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadSize }
});

const soundUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, "sounds");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname).replace(/[^.\w]/g, "").slice(0, 8)}`)
  }),
  limits: { fileSize: MAX_SOUND_BYTES, files: 1 }
});

const notifySoundUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, "notify-sounds");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname).replace(/[^.\w]/g, "").slice(0, 8)}`)
  }),
  limits: { fileSize: MAX_SOUND_BYTES, files: 1 }
});

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(config.uploadDir, "avatars");
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname)}`)
});

const avatarUpload = multer({
  storage: avatarStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedExt = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
    const ext = path.extname(file.originalname).toLowerCase();
    if (!file.mimetype.startsWith("image/") && !allowedExt.has(ext)) {
      return cb(new Error("Apenas imagens são permitidas."));
    }
    cb(null, true);
  }
});

const json = express.json();

const receiptUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, "receipts");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      file.originalname = Buffer.from(file.originalname, "latin1").toString("utf8");
      cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname)}`);
    }
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image\/|application\/pdf)/.test(file.mimetype))
});

const stickerUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, "stickers");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuid()}${file.mimetype === "image/webp" ? ".webp" : file.mimetype === "image/gif" ? ".gif" : ".png"}`)
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|webp|gif)$/.test(file.mimetype))
});

export function apiRouter(io) {
  const router = express.Router();

  const notifyProfile = (user) => io.emit("user:updated", user);

  /* ── Sessão e perfil ── */

  router.post("/auth/login", json, loginLimiter, (req, res) => {
    const { username, password } = req.body || {};
    const user = username ? findUserByUsername(String(username).trim()) : null;
    if (!user || !user.active || !bcrypt.compareSync(password || "", user.password_hash)) {
      return res.status(401).json({ error: "Usuário ou senha incorretos." });
    }
    res.json({ token: signToken(user), user: userPublic(user) });
  });

  router.get("/me", authenticate, (req, res) => {
    res.json({ user: userPublic(req.user) });
  });

  router.patch("/me", authenticate, json, (req, res) => {
    const { displayName, about, color } = req.body || {};
    if (displayName !== undefined && !String(displayName).trim()) {
      return res.status(400).json({ error: "O nome não pode ficar vazio." });
    }
    let user;
    try {
      user = updateUser(req.user.id, { displayName, about, color });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    notifyProfile(user);
    res.json({ user });
  });

  router.patch("/me/avatar", authenticate, avatarUpload.single("avatar"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Escolha uma imagem." });
    const user = updateUser(req.user.id, { avatarUrl: `/avatars/${req.file.filename}` });
    notifyProfile(user);
    res.json({ user });
  });

  router.patch("/me/cover", authenticate, avatarUpload.single("cover"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Escolha uma imagem." });
    const user = updateUser(req.user.id, { coverUrl: `/avatars/${req.file.filename}` });
    notifyProfile(user);
    res.json({ user });
  });

  router.delete("/me/cover", authenticate, (req, res) => {
    const user = updateUser(req.user.id, { coverUrl: null });
    notifyProfile(user);
    res.json({ user });
  });

  router.post("/avatars", authenticate, avatarUpload.single("avatar"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Escolha uma imagem." });
    res.status(201).json({ avatarUrl: `/avatars/${req.file.filename}` });
  });

  router.get("/users", authenticate, (_req, res) => {
    res.json({ users: listUsers().filter((user) => user.active && user.role !== "admin" && user.username !== "admin") });
  });

  /* ── Versão do frontend publicado (para avisar abas antigas) ── */

  router.get("/version", (_req, res) => {
    let version = "dev";
    try {
      version = String(fs.statSync(path.join(config.frontendDist, "index.html")).mtimeMs);
    } catch {
      // sem build
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ version });
  });

  /* ── Senha e sessões ── */

  // Desconecta os outros aparelhos da pessoa (mantém o socket deste, informado no cabeçalho).
  async function dropOtherSockets(userId, keepSocketId) {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    sockets.forEach((item) => {
      if (item.id !== keepSocketId) {
        item.emit("session:revoked");
        item.disconnect(true);
      }
    });
  }

  router.post("/me/password", authenticate, json, async (req, res) => {
    const result = changeOwnPassword(req.user.id, req.body?.current, req.body?.next);
    if (result.error) return res.status(400).json(result);
    await dropOtherSockets(req.user.id, req.get("x-socket-id"));
    res.json({ token: signToken(result.user), user: userPublic(result.user) });
  });

  router.post("/me/logout-others", authenticate, async (req, res) => {
    const result = logoutOtherDevices(req.user.id);
    await dropOtherSockets(req.user.id, req.get("x-socket-id"));
    res.json({ token: signToken(result.user), user: userPublic(result.user) });
  });

  /* ── Convites (sem login) ── */

  router.get("/invites/:token", inviteLimiter, (req, res) => {
    const invite = checkInvite(req.params.token);
    if (!invite) return res.status(404).json({ error: "Este convite não é mais válido. Peça um novo ao administrador." });
    res.json({ ok: true, expiresAt: invite.expiresAt });
  });

  router.post("/invites/:token/accept", inviteLimiter, json, (req, res) => {
    const result = acceptInvite(req.params.token, req.body || {});
    if (result.error) return res.status(400).json(result);
    io.emit("user:updated", userPublic(result.user));
    res.status(201).json({ token: signToken(result.user), user: userPublic(result.user) });
  });

  /* ── Status / não perturbe ── */

  router.patch("/me/status", authenticate, json, (req, res) => {
    const result = setStatus(req.user.id, req.body || {});
    if (result.error) return res.status(400).json(result);
    notifyProfile(result.user);
    res.json(result);
  });

  /* ── Enquetes ── */

  router.post("/conversations/:id/polls", authenticate, json, (req, res) => {
    const result = createPoll(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    if (result.error) return res.status(400).json(result);
    memberIdsOf(req.params.id).forEach((userId) => io.in(`user:${userId}`).socketsJoin(req.params.id));
    io.to(req.params.id).emit("message:new", { ...result.message, clientId: req.body?.clientId || null });
    res.status(201).json(result);
  });

  router.post("/messages/:id/vote", authenticate, json, (req, res) => {
    const result = votePoll(req.params.id, req.user.id, req.body?.choices);
    if (!result) return res.status(404).json({ error: "Enquete não encontrada." });
    io.to(result.message.conversationId).emit("message:updated", result.message);
    res.json(result);
  });

  /* ── Bora jogar? ── */

  router.post("/conversations/:id/games", authenticate, json, (req, res) => {
    const result = createGameInvite(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    if (result.error) return res.status(400).json(result);
    const message = announceNewMessage(io, result.message, { clientId: req.body?.clientId || null });
    res.status(201).json({ message });
  });

  router.post("/messages/:id/game-answer", authenticate, json, (req, res) => {
    const result = answerGame(req.params.id, req.user.id, req.body?.answer);
    if (!result) return res.status(404).json({ error: "Convite não encontrado." });
    if (result.error) return res.status(409).json(result);
    io.to(result.message.conversationId).emit("message:updated", result.message);
    res.json(result);
  });

  /* ── Mensagens agendadas ── */

  router.get("/conversations/:id/scheduled", authenticate, (req, res) => {
    res.json({ scheduled: listScheduled(req.params.id, req.user.id) });
  });

  router.post("/conversations/:id/scheduled", authenticate, json, (req, res) => {
    const result = scheduleMessage(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    if (result.error) return res.status(400).json(result);
    res.status(201).json(result);
  });

  /* ── Soundboard ── */

  router.get("/sounds", authenticate, (_req, res) => res.json({ sounds: listSounds() }));

  router.post("/sounds", authenticate, (req, res) => {
    soundUpload.single("file")(req, res, (error) => {
      if (error) return res.status(400).json({ error: error.code === "LIMIT_FILE_SIZE" ? "Som grande demais: até 512 KB." : "Não foi possível enviar o som." });
      const result = addSound(req.user.id, req.body || {}, req.file);
      if (result.error) return res.status(400).json(result);
      io.emit("sounds:changed");
      res.status(201).json(result);
    });
  });

  router.delete("/sounds/:id", authenticate, (req, res) => {
    const result = deleteSound(req.params.id, req.user);
    if (result.error) return res.status(result.status).json({ error: result.error });
    io.emit("sounds:changed");
    res.json(result);
  });

  router.get("/sounds/:id/file", authenticate, (req, res) => {
    const file = getSoundFile(req.params.id);
    if (!file || !fs.existsSync(file.path)) return res.status(404).json({ error: "Som não encontrado." });
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, max-age=604800, immutable");
    res.type(file.mimeType);
    res.sendFile(path.resolve(file.path));
  });

  router.patch("/scheduled/:id", authenticate, json, (req, res) => {
    const result = updateScheduled(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Agendamento não encontrado." });
    if (result.error) return res.status(400).json(result);
    res.json(result);
  });

  router.delete("/scheduled/:id", authenticate, (req, res) => res.json(cancelScheduled(req.params.id, req.user.id)));

  /* ── Comissões: metas e comprovantes ── */

  router.put("/conversations/:id/commission-goals", authenticate, json, (req, res) => {
    const result = setGoal(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(403).json({ error: "Só admins do grupo definem metas." });
    if (result.error) return res.status(400).json(result);
    io.to(req.params.id).emit("commissions:changed", { conversationId: req.params.id });
    res.json(result);
  });

  router.post("/commissions/:id/receipt", authenticate, receiptUpload.single("receipt"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Envie uma imagem ou PDF de até 15 MB." });
    const result = attachReceipt(req.params.id, req.user.id, req.file);
    if (!result) {
      fs.rmSync(req.file.path, { force: true });
      return res.status(403).json({ error: "Só admins do grupo anexam comprovantes." });
    }
    if (result.previous) fs.rmSync(result.previous, { force: true });
    io.to(result.conversationId).emit("commissions:changed", { conversationId: result.conversationId });
    res.json({ ok: true });
  });

  router.get("/commissions/:id/receipt", authenticate, (req, res) => {
    const row = commissionRow(req.params.id);
    if (!canSeeReceipt(row, req.user.id) || !row.receipt_path || !fs.existsSync(row.receipt_path)) {
      return res.status(404).json({ error: "Comprovante não encontrado." });
    }
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    if (/^image\/(png|jpe?g|webp|gif)$/.test(row.receipt_mime) && !req.query.download) {
      res.type(row.receipt_mime);
      return res.sendFile(path.resolve(row.receipt_path));
    }
    res.download(row.receipt_path, row.receipt_name);
  });

  /* ── Fixadas, biblioteca, busca e encaminhar ── */

  router.post("/messages/:id/pin", authenticate, json, (req, res) => {
    const result = pinMessage(req.params.id, req.user.id, req.body?.pinned !== false);
    if (!result) return res.status(404).json({ error: "Mensagem não encontrada." });
    if (result.error) return res.status(400).json(result);
    syncConversation(io, result.conversationId);
    res.json(result);
  });

  router.get("/conversations/:id/library", authenticate, (req, res) => {
    const type = ["media", "docs", "links"].includes(req.query.type) ? req.query.type : "media";
    const result = conversationLibrary(req.params.id, req.user.id, type, req.query.before || null, req.query.sender || null);
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    res.json(result);
  });

  /* ── Som de notificação próprio ── */

  router.get("/me/notify-sound", authenticate, (req, res) => {
    const sound = getNotifySound(req.user.id);
    res.json({ sound: sound ? { name: sound.name, updatedAt: sound.updatedAt } : null });
  });

  router.get("/me/notify-sound/file", authenticate, (req, res) => {
    const sound = getNotifySound(req.user.id);
    if (!sound || !fs.existsSync(sound.path)) return res.status(404).json({ error: "Sem som próprio." });
    res.type(sound.mimeType).set("Cache-Control", "private, max-age=0").sendFile(path.resolve(sound.path));
  });

  router.put("/me/notify-sound", authenticate, (req, res) => {
    notifySoundUpload.single("file")(req, res, (error) => {
      if (error) return res.status(400).json({ error: error.code === "LIMIT_FILE_SIZE" ? "Som grande demais: até 512 KB." : "Não foi possível enviar o som." });
      const result = setNotifySound(req.user.id, req.file);
      if (result.error) return res.status(400).json(result);
      io.to(`user:${req.user.id}`).emit("notify-sound:changed", result.sound);
      res.json(result);
    });
  });

  router.delete("/me/notify-sound", authenticate, (req, res) => {
    clearNotifySound(req.user.id);
    io.to(`user:${req.user.id}`).emit("notify-sound:changed", null);
    res.json({ ok: true });
  });

  /* ── Rascunhos sincronizados ── */

  router.get("/drafts", authenticate, (req, res) => res.json({ drafts: listDrafts(req.user.id) }));

  router.put("/drafts/:conversationId", authenticate, json, (req, res) => {
    const draft = saveDraft(req.user.id, req.params.conversationId, req.body?.text);
    if (!draft) return res.status(404).json({ error: "Conversa não encontrada." });
    // Os outros aparelhos da pessoa recebem; quem mandou se reconhece pelo clientId.
    io.to(`user:${req.user.id}`).emit("draft:update", { ...draft, clientId: String(req.body?.clientId || "") });
    res.json({ draft });
  });

  /* ── "Pra depois" ── */

  router.get("/later", authenticate, (req, res) => res.json({ items: listLater(req.user.id) }));

  router.post("/messages/:id/later", authenticate, json, (req, res) => {
    const result = setLater(req.user.id, req.params.id, req.body?.at);
    if (!result) return res.status(404).json({ error: "Mensagem não encontrada." });
    if (result.error) return res.status(400).json(result);
    io.to(`user:${req.user.id}`).emit("later:changed");
    res.status(201).json(result);
  });

  router.delete("/later/:id", authenticate, (req, res) => {
    if (!cancelLater(req.user.id, req.params.id)) return res.status(404).json({ error: "Lembrete não encontrado." });
    io.to(`user:${req.user.id}`).emit("later:changed");
    res.json({ ok: true });
  });

  router.get("/search", authenticate, (req, res) => {
    res.json({ results: searchMessages(req.user.id, req.query.q) });
  });

  router.post("/messages/:id/forward", authenticate, json, (req, res) => {
    const created = forwardMessage(req.params.id, req.user.id, req.body?.conversationIds || [], config.uploadDir);
    if (!created) return res.status(404).json({ error: "Essa mensagem não pode ser encaminhada." });
    created.forEach((message) => {
      memberIdsOf(message.conversationId).forEach((userId) => io.in(`user:${userId}`).socketsJoin(message.conversationId));
      io.to(message.conversationId).emit("message:new", message);
    });
    res.json({ count: created.length });
  });

  /* ── Figurinhas ── */

  router.get("/stickers", authenticate, (req, res) => res.json({ stickers: listStickers(req.user.id) }));

  router.post("/stickers", authenticate, stickerUpload.single("sticker"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Envie uma imagem PNG, WEBP ou GIF de até 2 MB." });
    const result = saveSticker(req.user.id, `/stickers/${req.file.filename}`);
    if (result.error) return res.status(400).json(result);
    res.status(201).json(result);
  });

  router.post("/stickers/save", authenticate, json, (req, res) => {
    const result = saveSticker(req.user.id, req.body?.url);
    if (result.error) return res.status(400).json(result);
    res.status(201).json(result);
  });

  router.delete("/stickers/:id", authenticate, (req, res) => res.json(removeSticker(req.user.id, req.params.id)));

  /* ── Canais só de voz ── */

  router.get("/channels", authenticate, (_req, res) => res.json({ channels: listChannels() }));

  router.post("/channels", authenticate, json, (req, res) => {
    const result = createChannel(req.user.id, req.body?.title);
    if (result.error) return res.status(400).json({ error: result.error });
    io.emit("channels:changed");
    res.status(201).json(result);
  });

  router.patch("/channels/:id", authenticate, json, (req, res) => {
    const result = renameChannel(req.params.id, req.user, req.body?.title);
    if (!result) return res.status(403).json({ error: "Só quem criou o canal pode alterá-lo." });
    if (result.error) return res.status(400).json({ error: result.error });
    io.emit("channels:changed");
    res.json(result);
  });

  router.delete("/channels/:id", authenticate, (req, res) => {
    const result = deleteChannel(req.params.id, req.user);
    if (!result) return res.status(403).json({ error: "Só quem criou o canal pode apagá-lo." });
    io.emit("channels:changed");
    io.emit("voice:state", { conversationId: req.params.id, participants: [], startedAt: null });
    res.json(result);
  });

  /* ── Chamadas: servidores ICE (STUN/TURN) ── */

  router.get("/voice/config", authenticate, (req, res) => {
    let iceServers = iceServersFor(req.user.id);
    try {
      if (process.env.ICE_SERVERS) iceServers = JSON.parse(process.env.ICE_SERVERS);
    } catch {
      // ICE_SERVERS inválido: mantém o padrão (STUN + TURN do .env).
    }
    res.json({ iceServers });
  });

  /* ── Notificações push ── */

  router.get("/push/key", (_req, res) => res.json({ publicKey: vapidPublicKey }));

  router.post("/push/subscribe", authenticate, json, (req, res) => {
    if (!saveSubscription(req.user.id, req.body?.subscription)) return res.status(400).json({ error: "Inscrição inválida." });
    res.status(201).json({ ok: true });
  });

  router.delete("/push/subscribe", authenticate, json, (req, res) => {
    if (req.body?.endpoint) removeSubscription(req.body.endpoint);
    res.json({ ok: true });
  });

  /* ── Conversas ── */

  router.get("/conversations", authenticate, (req, res) => {
    res.json({ conversations: listConversationsForUser(req.user.id) });
  });

  router.post("/conversations", authenticate, json, (req, res) => {
    const { type, title, memberIds = [], directUserId, avatarUrl = null } = req.body || {};
    if (type === "group" && !String(title || "").trim()) {
      return res.status(400).json({ error: "Dê um nome ao grupo." });
    }
    const conversation = type === "direct"
      ? ensureDirectConversation(req.user.id, directUserId)
      : createConversation({ type: "group", title, memberIds, createdBy: req.user.id, avatarUrl });
    if (!conversation) return res.status(400).json({ error: "Não é possível conversar com esse usuário." });
    syncConversation(io, conversation.id);
    res.status(201).json({ conversation });
  });

  router.get("/conversations/:id", authenticate, (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) return res.status(404).json({ error: "Conversa não encontrada." });
    const page = req.query.around
      ? messagesAround(req.params.id, req.user.id, req.query.around) || { messages: [], hasMore: false }
      : listMessages(req.params.id, req.user.id, {
          before: req.query.before || null,
          limit: Math.min(Number(req.query.limit) || 60, 200)
        });
    res.json({ conversation: { ...conversation, pinned: listPinnedMessages(req.params.id) }, ...page });
  });

  router.patch("/conversations/:id/pin", authenticate, json, (req, res) => {
    const result = setPinned(req.params.id, req.user.id, Boolean(req.body?.pinned));
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    if (result.error) return res.status(400).json({ error: result.error });
    io.to(`user:${req.user.id}`).emit("conversation:changed", { conversationId: req.params.id });
    res.json(result);
  });

  router.patch("/conversations/:id/disappearing", authenticate, json, (req, res) => {
    const result = setDisappearing(req.params.id, req.user.id, req.body?.seconds ?? null);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    if (result.systemMessage) {
      io.to(req.params.id).emit("message:new", result.systemMessage);
      memberIdsOf(req.params.id).forEach((userId) => io.to(`user:${userId}`).emit("conversation:changed", { conversationId: req.params.id }));
    }
    res.json({ disappearingSeconds: result.conversation.disappearingSeconds });
  });

  router.patch("/conversations/:id/work-tools", authenticate, json, (req, res) => {
    const result = setWorkTools(req.params.id, req.user.id, Boolean(req.body?.enabled));
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    memberIdsOf(req.params.id).forEach((userId) => io.to(`user:${userId}`).emit("conversation:changed", { conversationId: req.params.id }));
    res.json(result);
  });

  /* ── Grupos ── */

  router.get("/groups/discover", authenticate, (req, res) => {
    res.json({ groups: listDiscoverableGroups(req.user.id) });
  });

  router.post("/groups/:id/join-requests", authenticate, (req, res) => {
    const request = requestGroupJoin(req.params.id, req.user.id);
    if (!request) return res.status(404).json({ error: "Grupo não encontrado." });
    syncConversation(io, req.params.id);
    res.status(201).json({ request });
  });

  router.delete("/groups/:id/join-requests", authenticate, (req, res) => {
    const request = cancelGroupJoin(req.params.id, req.user.id);
    syncConversation(io, req.params.id);
    res.json({ request });
  });

  router.get("/groups/:id/join-requests", authenticate, (req, res) => {
    const requests = listGroupJoinRequests(req.params.id, req.user.id);
    if (!requests) return res.status(403).json({ error: "Só admins do grupo veem as solicitações." });
    res.json({ requests });
  });

  router.patch("/groups/join-requests/:requestId", authenticate, json, (req, res) => {
    const result = decideGroupJoinRequest(req.params.requestId, req.user.id, Boolean(req.body?.approve));
    if (!result) return res.status(403).json({ error: "Solicitação não encontrada." });
    syncConversation(io, result.conversationId, [result.userId]);
    res.json({ result: { ...result, systemMessage: undefined } });
  });

  router.get("/groups/:id/settings", authenticate, (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) return res.status(403).json({ error: "Você não participa deste grupo." });
    const requests = listGroupJoinRequests(req.params.id, req.user.id) || [];
    const availableUsers = conversation.myRole === "admin" ? listUsersOutsideGroup(req.params.id) : [];
    res.json({ conversation, requests, availableUsers });
  });

  router.patch("/groups/:id", authenticate, json, (req, res) => {
    const result = updateGroup(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(403).json({ error: "Só admins podem editar o grupo." });
    syncConversation(io, req.params.id);
    res.json({ conversation: result.conversation });
  });

  router.delete("/groups/:id", authenticate, (req, res) => {
    const memberIds = memberIdsOf(req.params.id);
    const result = deleteGroup(req.params.id, req.user.id);
    if (!result) return res.status(403).json({ error: "Só admins podem apagar o grupo." });
    memberIds.forEach((userId) => detachUser(io, req.params.id, userId));
    res.json({ result });
  });

  router.post("/groups/:id/members", authenticate, json, (req, res) => {
    const userIds = req.body?.userIds || (req.body?.userId ? [req.body.userId] : []);
    const result = addGroupMembers(req.params.id, req.user.id, userIds);
    if (!result) return res.status(403).json({ error: "Só admins podem adicionar participantes." });
    syncConversation(io, req.params.id);
    res.status(201).json({ conversation: result.conversation });
  });

  router.delete("/groups/:id/members/:userId", authenticate, (req, res) => {
    const result = removeGroupMember(req.params.id, req.user.id, req.params.userId);
    if (!result) return res.status(403).json({ error: "Não foi possível remover esse participante." });
    detachUser(io, req.params.id, req.params.userId);
    syncConversation(io, req.params.id);
    res.json({ conversation: result.conversation });
  });

  router.post("/groups/:id/leave", authenticate, (req, res) => {
    const result = leaveGroup(req.params.id, req.user.id);
    if (!result) return res.status(404).json({ error: "Você não participa deste grupo." });
    detachUser(io, req.params.id, req.user.id);
    if (!result.deleted) syncConversation(io, req.params.id);
    res.json({ result });
  });

  router.patch("/groups/:id/members/:userId", authenticate, json, (req, res) => {
    const conversation = setGroupMemberRole(req.params.id, req.user.id, req.params.userId, req.body?.role);
    if (conversation?.error) return res.status(400).json({ error: conversation.error });
    if (!conversation) return res.status(403).json({ error: "Só admins podem mudar funções." });
    syncConversation(io, req.params.id);
    res.json({ conversation });
  });

  /* ── Pendências ── */

  const emitTaskChange = (conversationId, event) => {
    if (event) io.to(conversationId).emit("message:new", event);
    io.to(conversationId).emit("tasks:changed", { conversationId });
  };

  const notifyAssignee = (task, actor) => {
    if (!task.assignee || task.assignee.id === actor.id) return;
    sendPush([task.assignee.id], {
      title: task.conversationTitle || actor.display_name,
      body: `${actor.display_name} passou uma pendência para você: ${task.title}${task.dueDate ? ` (prazo ${task.dueDate.split("-").reverse().join("/")})` : ""}`,
      icon: "/icons/icon-192.png",
      tag: `task-${task.id}`,
      conversationId: task.conversationId
    });
  };

  router.get("/tasks/mine", authenticate, (req, res) => {
    res.json({ tasks: listMyTasks(req.user.id) });
  });

  router.get("/conversations/:id/tasks", authenticate, (req, res) => {
    const tasks = listTasks(req.params.id, req.user.id);
    if (!tasks) return res.status(404).json({ error: "Conversa não encontrada." });
    res.json({ tasks });
  });

  router.post("/conversations/:id/tasks", authenticate, json, (req, res) => {
    const result = createTask(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Conversa não encontrada." });
    if (result.error) return res.status(400).json({ error: result.error });
    emitTaskChange(req.params.id, result.event);
    notifyAssignee(result.task, req.user);
    res.status(201).json({ task: result.task });
  });

  router.patch("/tasks/:id", authenticate, json, (req, res) => {
    const result = updateTask(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(404).json({ error: "Pendência não encontrada." });
    if (result.error) return res.status(400).json({ error: result.error });
    emitTaskChange(result.task.conversationId, result.event);
    if (result.task.assignee && result.task.assignee.id !== result.previousAssignee) notifyAssignee(result.task, req.user);
    res.json({ task: result.task });
  });

  router.delete("/tasks/:id", authenticate, (req, res) => {
    const result = deleteTask(req.params.id, req.user.id);
    if (!result) return res.status(404).json({ error: "Pendência não encontrada." });
    if (result.error) return res.status(403).json({ error: result.error });
    emitTaskChange(result.conversationId, null);
    res.json({ ok: true });
  });

  /* ── Comissões (por grupo) ── */

  router.get("/conversations/:id/commissions", authenticate, (req, res) => {
    const result = listCommissions(req.params.id, req.user.id);
    if (!result) return res.status(404).json({ error: "Grupo não encontrado." });
    res.json({ ...result, goals: listGoals(req.params.id, req.user.id) });
  });

  router.post("/conversations/:id/commissions", authenticate, json, (req, res) => {
    const result = createCommission(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(403).json({ error: "Só admins do grupo podem lançar comissões." });
    if (result.error) return res.status(400).json({ error: result.error });
    io.to(req.params.id).emit("commissions:changed", { conversationId: req.params.id });
    res.status(201).json(result);
  });

  router.patch("/commissions/:id", authenticate, json, (req, res) => {
    const result = updateCommission(req.params.id, req.user.id, req.body || {});
    if (!result) return res.status(403).json({ error: "Só admins do grupo podem alterar comissões." });
    if (result.error) return res.status(400).json({ error: result.error });
    io.to(result.commission.conversationId).emit("commissions:changed", { conversationId: result.commission.conversationId });
    res.json(result);
  });

  router.delete("/commissions/:id", authenticate, (req, res) => {
    const result = deleteCommission(req.params.id, req.user.id);
    if (!result) return res.status(403).json({ error: "Só admins do grupo podem apagar comissões." });
    io.to(result.conversationId).emit("commissions:changed", { conversationId: result.conversationId });
    res.json({ ok: true });
  });

  /* ── Mensagens ── */

  router.post("/conversations/:id/messages", authenticate, upload.array("attachments", 10), (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) {
      (req.files || []).forEach((file) => fs.rmSync(file.path, { force: true }));
      return res.status(404).json({ error: "Conversa não encontrada." });
    }
    const attachments = uniqueUploadedFiles(req.files || []);
    const sticker = req.body.sticker && STICKER_URL_RE.test(req.body.sticker) ? req.body.sticker : null;
    const content = sticker || String(req.body.content || "").replace(/\s+$/u, "");
    if (!content.trim() && attachments.length === 0) {
      return res.status(400).json({ error: "Mensagem vazia." });
    }
    const message = createMessage({
      conversationId: req.params.id,
      senderId: req.user.id,
      kind: sticker ? "sticker" : "text",
      content,
      replyToMessageId: req.body.replyToMessageId || null,
      attachments
    });
    const announced = announceNewMessage(io, message, { clientId: req.body.clientId || null, preview: schedulePreview });
    res.status(201).json({ message: announced });
  });

  router.patch("/messages/:id", authenticate, json, (req, res) => {
    const previousUrl = extractFirstUrl(getMessage(req.params.id)?.content || "");
    const message = editMessage({ messageId: req.params.id, userId: req.user.id, content: req.body?.content });
    if (message && !message.error && extractFirstUrl(message.content) !== previousUrl) {
      clearPreview(message.id);
      message.linkPreview = null;
      schedulePreview(io, message.id);
    }
    if (message?.error) return res.status(400).json({ error: message.error });
    if (!message) return res.status(403).json({ error: "Você não pode editar essa mensagem." });
    io.to(message.conversationId).emit("message:updated", message);
    res.json({ message });
  });

  router.delete("/messages/:id", authenticate, (req, res) => {
    const scope = req.query.scope === "all" ? "all" : "me";
    const result = deleteMessage({ messageId: req.params.id, userId: req.user.id, scope });
    if (result?.error) return res.status(400).json({ error: result.error });
    if (!result) return res.status(404).json({ error: "Mensagem não encontrada." });
    if (result.scope === "all") {
      io.to(result.message.conversationId).emit("message:updated", result.message);
      syncConversation(io, result.message.conversationId);
    } else {
      io.to(`user:${req.user.id}`).emit("message:hidden", { messageId: result.messageId, conversationId: result.conversationId });
    }
    res.json({ ok: true });
  });

  router.post("/messages/:id/reactions", authenticate, json, (req, res) => {
    const message = reactToMessage({ messageId: req.params.id, userId: req.user.id, emoji: req.body?.emoji });
    if (!message) return res.status(404).json({ error: "Mensagem não encontrada." });
    io.to(message.conversationId).emit("message:updated", message);
    res.json({ message });
  });

  router.get("/messages/:id/preview-image", authenticate, (req, res) => {
    const message = getMessage(req.params.id);
    const file = message && !message.deletedAt && message.linkPreview && isMember(message.conversationId, req.user.id)
      && (!message.expiresAt || message.expiresAt > new Date().toISOString())
      ? previewImagePath(message.id)
      : null;
    if (!file) return res.status(404).end();
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.set("Cache-Control", "private, max-age=86400");
    res.sendFile(file);
  });

  router.get("/files/:id", authenticate, (req, res) => {
    const file = getAttachment(req.params.id);
    if (!file || !isMember(file.conversation_id, req.user.id) || !fs.existsSync(file.path)) {
      return res.status(404).json({ error: "Arquivo não encontrado." });
    }
    // Só mídia é exibida inline; o resto (incluindo SVG/HTML) sempre baixa, para não rodar script no site.
    const inlineSafe = /^(image\/(png|jpe?g|gif|webp|avif|bmp)|video\/|audio\/)/.test(file.mime_type);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    if (req.query.download || !inlineSafe) return res.download(file.path, file.original_name);
    res.type(file.mime_type);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.sendFile(path.resolve(file.path));
  });

  router.use((err, _req, res, next) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "Arquivo acima do limite permitido." });
    }
    if (err.message === "Apenas imagens são permitidas.") {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message || "Erro interno no upload." });
  });

  return router;
}

function uniqueUploadedFiles(files = []) {
  const seen = new Set();
  const unique = [];

  for (const file of files) {
    let key = `${file.originalname}:${file.size}:${file.mimetype}`;
    try {
      key = crypto.createHash("sha256").update(fs.readFileSync(file.path)).digest("hex");
    } catch {
      // Mantém a chave por metadados se o arquivo não puder ser lido.
    }

    if (seen.has(key)) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch {
        // Se a limpeza falhar, a mensagem ainda é criada sem o anexo duplicado.
      }
      continue;
    }

    seen.add(key);
    unique.push(file);
  }

  return unique;
}

/** Busca a prévia do link em segundo plano e avisa a conversa quando ficar pronta. */
export function schedulePreview(io, messageId) {
  attachPreview(messageId)
    .then((updated) => updated && io.to(updated.conversationId).emit("message:updated", updated))
    .catch((error) => console.error("Falha na prévia de link:", error.message));
}
