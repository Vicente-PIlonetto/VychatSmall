import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { findUserById } from "../db/repository.js";

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: "7d" });
}

export function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : req.query.token || null;
  if (!token) return res.status(401).json({ error: "Token ausente." });
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = findUserById(payload.sub);
    if (!user || !user.active) return res.status(401).json({ error: "Usuário inválido." });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "Token inválido." });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Acesso restrito ao admin." });
  next();
}

export function socketAuth(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Token ausente."));
    const payload = jwt.verify(token, config.jwtSecret);
    const user = findUserById(payload.sub);
    if (!user || !user.active) return next(new Error("Usuário inválido."));
    socket.user = user;
    next();
  } catch {
    next(new Error("Token inválido."));
  }
}
