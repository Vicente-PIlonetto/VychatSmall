import { db, isExpired } from "./database.js";
import { createMessage, getMessage, isMember } from "./repository.js";

/* "Bora jogar?": convite com jogo, horário e vagas; cada um responde tô dentro / talvez / não. */

const ANSWERS = new Set(["yes", "maybe", "no"]);

export function createGameInvite(conversationId, userId, { game, startsAt, slots }) {
  if (!isMember(conversationId, userId)) return null;
  const title = String(game || "").trim().slice(0, 60);
  const at = new Date(startsAt);
  const limit = slots === undefined || slots === null || slots === "" ? null : Number(slots);
  if (!title) return { error: "Diga qual jogo." };
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60000) return { error: "Escolha um horário a partir de agora." };
  if (at.getTime() > Date.now() + 60 * 864e5) return { error: "Marque para no máximo 60 dias à frente." };
  if (limit !== null && (!Number.isInteger(limit) || limit < 2 || limit > 50)) return { error: "Vagas: de 2 a 50 (ou deixe sem limite)." };
  let message;
  db.transaction(() => {
    message = createMessage({ conversationId, senderId: userId, content: `🎮 ${title}`, kind: "text" });
    db.prepare("UPDATE messages SET kind = 'game' WHERE id = ?").run(message.id);
    db.prepare("INSERT INTO game_invites (message_id, title, starts_at, slots) VALUES (?, ?, ?, ?)").run(message.id, title, at.toISOString(), limit);
    db.prepare("INSERT INTO game_answers (message_id, user_id, answer) VALUES (?, ?, 'yes')").run(message.id, userId);
  })();
  return { message: getMessage(message.id) };
}

export function answerGame(messageId, userId, answer) {
  if (!ANSWERS.has(answer)) return null;
  const message = db.prepare("SELECT * FROM messages WHERE id = ? AND kind = 'game' AND deleted_at IS NULL").get(messageId);
  if (!message || isExpired(message) || !isMember(message.conversation_id, userId)) return null;
  if (answer === "yes") {
    const { slots } = db.prepare("SELECT slots FROM game_invites WHERE message_id = ?").get(messageId) || {};
    const taken = db.prepare("SELECT COUNT(*) AS n FROM game_answers WHERE message_id = ? AND answer = 'yes' AND user_id != ?").get(messageId, userId).n;
    if (slots && taken >= slots) return { error: `Lotado: já tem ${slots} confirmados.` };
  }
  db.prepare("INSERT INTO game_answers (message_id, user_id, answer) VALUES (?, ?, ?) ON CONFLICT(message_id, user_id) DO UPDATE SET answer = excluded.answer")
    .run(messageId, userId, answer);
  return { message: getMessage(messageId) };
}

/** Convites cuja hora chegou: marca como avisados e devolve quem avisar (confirmados e talvez). */
export function dueGames(now = new Date().toISOString()) {
  const rows = db.prepare(`
    SELECT g.message_id, g.title, m.conversation_id FROM game_invites g JOIN messages m ON m.id = g.message_id
    WHERE g.notified = 0 AND g.starts_at <= ? AND m.deleted_at IS NULL LIMIT 50
  `).all(now);
  return rows.map((row) => {
    db.prepare("UPDATE game_invites SET notified = 1 WHERE message_id = ?").run(row.message_id);
    const notify = db.prepare("SELECT user_id FROM game_answers WHERE message_id = ? AND answer IN ('yes', 'maybe')").all(row.message_id).map((item) => item.user_id);
    return { messageId: row.message_id, conversationId: row.conversation_id, title: row.title, notify };
  });
}
