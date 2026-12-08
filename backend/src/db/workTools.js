import { backfillWorkTools, db } from "./database.js";
import { getConversation } from "./repository.js";

/*
 * "Ferramentas de trabalho" por conversa: pendências, comissões e "sobre o projeto".
 * Desligadas por padrão (o app é usado entre amigos); ligadas automaticamente nas
 * conversas que já usavam pendências ou comissões.
 */

export function setWorkTools(conversationId, userId, enabled) {
  const conversation = getConversation(conversationId, userId);
  if (!conversation) return { error: "Conversa não encontrada.", status: 404 };
  if (conversation.type === "group" && conversation.myRole !== "admin") {
    return { error: "Só admins do grupo podem mudar isso.", status: 403 };
  }
  db.prepare("UPDATE conversations SET work_tools = ? WHERE id = ?").run(enabled ? 1 : 0, conversationId);
  return { workTools: Boolean(enabled) };
}

export { backfillWorkTools };
