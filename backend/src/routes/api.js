import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { config } from "../config.js";
import { authenticate, signToken } from "../middleware/auth.js";
import {
  createConversation,
  createMessage,
  createUser,
  deleteGroup,
  editMessage,
  ensureDirectConversation,
  findUserByUsername,
  getAttachment,
  getConversation,
  decideGroupJoinRequest,
  addGroupMember,
  listGroupJoinRequests,
  listConversationsForUser,
  listVisibleGroups,
  listMessages,
  listUsers,
  listUsersOutsideGroup,
  requestGroupJoin,
  setGroupMemberRole,
  updateGroup,
  updateUser,
  userPublic
} from "../db/repository.js";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuid()}${path.extname(file.originalname)}`)
});

export const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadSize }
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

export function apiRouter(io) {
  const router = express.Router();

  router.post("/auth/login", express.json(), (req, res) => {
    const { username, password } = req.body || {};
    const user = username ? findUserByUsername(username) : null;
    if (!user || !user.active || !bcrypt.compareSync(password || "", user.password_hash)) {
      return res.status(401).json({ error: "Usuário ou senha inválidos." });
    }
    res.json({ token: signToken(user), user: userPublic(user) });
  });

  router.get("/me", authenticate, (req, res) => {
    res.json({ user: userPublic(req.user) });
  });

  router.patch("/me/avatar", authenticate, avatarUpload.single("avatar"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Imagem não enviada." });
    const user = updateUser(req.user.id, { avatarUrl: `/avatars/${req.file.filename}` });
    res.json({ user });
  });

  router.post("/avatars", authenticate, avatarUpload.single("avatar"), (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Imagem não enviada." });
    res.status(201).json({ avatarUrl: `/avatars/${req.file.filename}` });
  });

  router.get("/users", authenticate, (_req, res) => {
    res.json({ users: listUsers().filter((user) => user.active) });
  });

  router.get("/conversations", authenticate, (req, res) => {
    res.json({ conversations: listConversationsForUser(req.user.id), groups: listVisibleGroups(req.user.id) });
  });

  router.post("/conversations", authenticate, express.json(), (req, res) => {
    const { type, title, memberIds = [], directUserId, avatarUrl = null } = req.body || {};
    const conversation = type === "direct"
      ? ensureDirectConversation(req.user.id, directUserId)
      : createConversation({ type: "group", title, memberIds, createdBy: req.user.id, avatarUrl });
    if (!conversation) return res.status(400).json({ error: "Conversa não permitida." });
    res.status(201).json({ conversation });
  });

  router.get("/conversations/:id", authenticate, (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) return res.status(404).json({ error: "Conversa não encontrada." });
    res.json({ conversation, messages: listMessages(req.params.id, req.user.id) });
  });

  router.post("/groups/:id/join-requests", authenticate, (req, res) => {
    const request = requestGroupJoin(req.params.id, req.user.id);
    if (!request) return res.status(404).json({ error: "Grupo não encontrado." });
    res.status(201).json({ request });
  });

  router.get("/groups/:id/join-requests", authenticate, (req, res) => {
    const requests = listGroupJoinRequests(req.params.id, req.user.id);
    if (!requests) return res.status(403).json({ error: "Apenas admins do grupo podem ver solicitações." });
    res.json({ requests });
  });

  router.patch("/groups/join-requests/:requestId", authenticate, express.json(), (req, res) => {
    const result = decideGroupJoinRequest(req.params.requestId, req.user.id, Boolean(req.body.approve));
    if (!result) return res.status(403).json({ error: "Solicitação não encontrada ou sem permissão." });
    res.json({ result });
  });

  router.get("/groups/:id/settings", authenticate, (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) return res.status(403).json({ error: "Sem acesso ao grupo." });
    const requests = listGroupJoinRequests(req.params.id, req.user.id) || [];
    const availableUsers = listUsersOutsideGroup(req.params.id);
    res.json({ conversation, requests, availableUsers });
  });

  router.patch("/groups/:id", authenticate, express.json(), (req, res) => {
    const conversation = updateGroup(req.params.id, req.user.id, req.body || {});
    if (!conversation) return res.status(403).json({ error: "Apenas admins do grupo podem alterar configurações." });
    res.json({ conversation });
  });

  router.delete("/groups/:id", authenticate, (req, res) => {
    const result = deleteGroup(req.params.id, req.user.id);
    if (!result) return res.status(403).json({ error: "Apenas admins do grupo podem apagar o grupo." });
    io.to(req.params.id).emit("group:deleted", result);
    res.json({ result });
  });

  router.post("/groups/:id/members", authenticate, express.json(), (req, res) => {
    const conversation = addGroupMember(req.params.id, req.user.id, req.body.userId);
    if (!conversation) return res.status(403).json({ error: "Apenas admins do grupo podem adicionar membros." });
    res.status(201).json({ conversation });
  });

  router.patch("/groups/:id/members/:userId", authenticate, express.json(), (req, res) => {
    const conversation = setGroupMemberRole(req.params.id, req.user.id, req.params.userId, req.body.role);
    if (conversation?.error) return res.status(400).json({ error: conversation.error });
    if (!conversation) return res.status(403).json({ error: "Apenas admins do grupo podem alterar cargos." });
    res.json({ conversation });
  });

  router.post("/conversations/:id/messages", authenticate, upload.array("attachments", 10), (req, res) => {
    const conversation = getConversation(req.params.id, req.user.id);
    if (!conversation) return res.status(404).json({ error: "Conversa não encontrada." });
    const attachments = uniqueUploadedFiles(req.files || []);
    const message = createMessage({
      conversationId: req.params.id,
      senderId: req.user.id,
      content: req.body.content || "",
      replyToMessageId: req.body.replyToMessageId || null,
      attachments
    });
    io.to(req.params.id).emit("message:new", message);
    res.status(201).json({ message });
  });

  router.patch("/messages/:id", authenticate, express.json(), (req, res) => {
    const message = editMessage({ messageId: req.params.id, userId: req.user.id, content: req.body.content || "" });
    if (!message) return res.status(403).json({ error: "Mensagem não encontrada ou sem permissão." });
    io.to(message.conversationId).emit("message:edited", message);
    res.json({ message });
  });

  router.get("/files/:id", authenticate, (req, res) => {
    const file = getAttachment(req.params.id);
    if (!file || !fs.existsSync(file.path)) return res.status(404).json({ error: "Arquivo não encontrado." });
    res.download(file.path, file.original_name);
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
      // Mantem a chave por metadados se o arquivo nao puder ser lido.
    }

    if (seen.has(key)) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch {
        // Se a limpeza falhar, a mensagem ainda deve ser criada sem o anexo duplicado.
      }
      continue;
    }

    seen.add(key);
    unique.push(file);
  }

  return unique;
}
