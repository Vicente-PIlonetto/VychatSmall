import express from "express";
import bcrypt from "bcryptjs";
import { authenticate, requireAdmin, signToken } from "../middleware/auth.js";
import { loginLimiter } from "../middleware/rateLimit.js";
import { createUser, deleteUser, findUserById, findUserByUsername, listUsers, updateUser, userPublic } from "../db/repository.js";
import { usageReport } from "../db/usage.js";
import { audit, createInvite, listAudit, listInvites, revokeInvite, revokeSessions, storageReport } from "../db/security.js";

export function adminApiRouter() {
  const router = express.Router();

  router.post("/auth/login", express.json(), loginLimiter, (req, res) => {
    const { username, password } = req.body || {};
    const user = username ? findUserByUsername(username) : null;
    if (!user || user.role !== "admin" || !user.active || !bcrypt.compareSync(password || "", user.password_hash)) {
      return res.status(401).json({ error: "Admin ou senha inválidos." });
    }
    res.json({ token: signToken(user), user: userPublic(user) });
  });

  router.get("/users", authenticate, requireAdmin, (_req, res) => {
    res.json({ users: listUsers() });
  });

  router.post("/users", authenticate, requireAdmin, express.json(), (req, res) => {
    const { username, displayName, password, role = "user" } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: "Usuário e senha são obrigatórios." });
    try {
      const user = createUser({ username, displayName, password, role });
      audit(req.user.id, "Criou conta", user.displayName, `@${user.username} · ${role === "admin" ? "admin" : "usuário"}`);
      res.status(201).json({ user });
    } catch (error) {
      res.status(409).json({ error: error.message === "Nome de usuário reservado." ? error.message : "Usuário já existe." });
    }
  });

  router.patch("/users/:id", authenticate, requireAdmin, express.json(), (req, res) => {
    const users = listUsers();
    const target = users.find((user) => user.id === req.params.id);
    const activeAdmins = users.filter((user) => user.role === "admin" && user.active);
    if (target?.role === "admin" && activeAdmins.length <= 1 && req.body.active === false) {
      return res.status(400).json({ error: "Não é permitido desativar o último admin ativo." });
    }
    const before = findUserById(req.params.id);
    const user = updateUser(req.params.id, req.body || {});
    if (!user) return res.status(404).json({ error: "Usuário não encontrado." });
    const body = req.body || {};
    if (body.password) {
      revokeSessions(req.params.id);
      audit(req.user.id, "Trocou a senha", user.displayName, "sessões abertas encerradas");
    }
    if (body.active !== undefined && Boolean(body.active) !== Boolean(before?.active)) {
      if (!body.active) revokeSessions(req.params.id);
      audit(req.user.id, body.active ? "Reativou conta" : "Desativou conta", user.displayName);
    }
    if (body.role && body.role !== before?.role) audit(req.user.id, "Mudou a função", user.displayName, body.role === "admin" ? "agora é admin" : "agora é usuário");
    res.json({ user });
  });

  router.delete("/users/:id", authenticate, requireAdmin, (req, res) => {
    const target = findUserById(req.params.id);
    const result = deleteUser(req.params.id);
    if (result?.ok) audit(req.user.id, "Apagou conta", target?.display_name, `@${target?.username}`);
    if (result?.error) return res.status(400).json({ error: result.error });
    if (!result) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json({ result });
  });

  router.get("/invites", authenticate, requireAdmin, (_req, res) => res.json({ invites: listInvites() }));

  router.post("/invites", authenticate, requireAdmin, express.json(), (req, res) => {
    const invite = createInvite(req.user.id, req.body || {});
    audit(req.user.id, "Criou convite", invite.note || "sem descrição", `${invite.maxUses} uso(s) · ${invite.role === "admin" ? "admin" : "usuário"}`);
    res.status(201).json({ invite });
  });

  router.delete("/invites/:token", authenticate, requireAdmin, (req, res) => {
    revokeInvite(req.params.token);
    audit(req.user.id, "Revogou convite", req.params.token.slice(0, 6) + "…");
    res.json({ ok: true });
  });

  router.get("/audit", authenticate, requireAdmin, (_req, res) => res.json({ entries: listAudit() }));

  router.get("/storage", authenticate, requireAdmin, (_req, res) => res.json(storageReport()));
  router.get("/usage", authenticate, requireAdmin, (_req, res) => res.json(usageReport()));

  return router;
}
