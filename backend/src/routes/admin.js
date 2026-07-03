import express from "express";
import bcrypt from "bcryptjs";
import { authenticate, requireAdmin, signToken } from "../middleware/auth.js";
import { createUser, deleteUser, findUserByUsername, listUsers, updateUser, userPublic } from "../db/repository.js";

export function adminApiRouter() {
  const router = express.Router();

  router.post("/auth/login", express.json(), (req, res) => {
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
      res.status(201).json({ user });
    } catch {
      res.status(409).json({ error: "Usuário já existe." });
    }
  });

  router.patch("/users/:id", authenticate, requireAdmin, express.json(), (req, res) => {
    const users = listUsers();
    const target = users.find((user) => user.id === req.params.id);
    const activeAdmins = users.filter((user) => user.role === "admin" && user.active);
    if (target?.role === "admin" && activeAdmins.length <= 1 && req.body.active === false) {
      return res.status(400).json({ error: "Não é permitido desativar o último admin ativo." });
    }
    const user = updateUser(req.params.id, req.body || {});
    if (!user) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json({ user });
  });

  router.delete("/users/:id", authenticate, requireAdmin, (req, res) => {
    const result = deleteUser(req.params.id);
    if (result?.error) return res.status(400).json({ error: result.error });
    if (!result) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json({ result });
  });

  return router;
}
