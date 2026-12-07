import { db } from "./database.js";
import { addSystemMessage, getConversation } from "./repository.js";

/* Mensagens temporárias: prazo por conversa. */

export const DISAPPEARING_OPTIONS = [3600, 86400, 604800, 7776000];

const LABELS = { 3600: "1 hora", 86400: "24 horas", 604800: "7 dias", 7776000: "90 dias" };

export function disappearingLabel(seconds) {
  return LABELS[seconds] || null;
}

/** Em grupo só admin muda; em conversa direta, qualquer um dos dois. */
export function setDisappearing(conversationId, userId, seconds) {
  const value = seconds === null || seconds === undefined || seconds === 0 ? null : Number(seconds);
  if (value !== null && !DISAPPEARING_OPTIONS.includes(value)) return { error: "Prazo inválido.", status: 400 };
  const conversation = getConversation(conversationId, userId);
  if (!conversation) return { error: "Conversa não encontrada.", status: 404 };
  if (conversation.type === "group" && conversation.myRole !== "admin") {
    return { error: "Só admins do grupo podem mudar as mensagens temporárias.", status: 403 };
  }
  if ((conversation.disappearingSeconds || null) === value) return { conversation, systemMessage: null };
  db.prepare("UPDATE conversations SET disappearing_seconds = ? WHERE id = ?").run(value, conversationId);
  const text = value ? `ativou mensagens temporárias: ${LABELS[value]}` : "desativou mensagens temporárias";
  const systemMessage = addSystemMessage(conversationId, userId, text);
  return { conversation: getConversation(conversationId, userId), systemMessage };
}
