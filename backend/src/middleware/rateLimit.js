import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const tooMany = (message) => (_req, res) => res.status(429).json({ error: message });

// Login: conta só tentativas que falham, por IP + usuário. Quem acerta a senha
// nunca é bloqueado e um atacante não consegue travar a conta dos outros.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip || "")}|${String(req.body?.username || "").trim().toLowerCase()}`,
  handler: tooMany("Muitas tentativas de login. Aguarde 15 minutos e tente de novo.")
});

// Convites públicos: limita por IP para impedir adivinhação de tokens.
export const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Muitas requisições. Aguarde alguns minutos.")
});
