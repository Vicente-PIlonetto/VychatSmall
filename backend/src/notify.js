import { findUserById, getConversation, getMessage, memberIdsOf } from "./db/repository.js";
import { saveMentions } from "./db/work.js";
import { sendPush } from "./push.js";

/*
 * Tudo o que acontece depois de uma mensagem nova existir: entra todo mundo na sala,
 * grava as menções, avisa por socket, busca a prévia do link e manda os pushes.
 * Usado pelo envio normal e pelas mensagens agendadas.
 */
export function announceNewMessage(io, message, { clientId = null, push = sendPush, preview } = {}) {
  const sender = findUserById(message.senderId);
  const conversation = getConversation(message.conversationId, message.senderId);
  memberIdsOf(message.conversationId).forEach((userId) => io.in(`user:${userId}`).socketsJoin(message.conversationId));
  const mentioned = saveMentions(message);
  const full = mentioned.length ? getMessage(message.id) : message;
  io.to(message.conversationId).emit("message:new", { ...full, clientId });
  preview?.(io, message.id);
  if (!sender || !conversation) return full;

  const isGroup = conversation.type === "group";
  const title = isGroup ? conversation.title : sender.display_name;
  if (mentioned.length) {
    push(mentioned, {
      title,
      body: message.expiresAt ? `${sender.display_name} mencionou você` : `${sender.display_name} mencionou você: ${message.content.slice(0, 140)}`,
      icon: "/icons/icon-192.png",
      tag: `mention-${message.id}`,
      conversationId: conversation.id
    });
  }

  const kind = message.attachments?.[0]?.kind;
  // Mensagem temporária: o push não leva o conteúdo (fica no celular depois de vencer).
  const body = message.expiresAt ? "Nova mensagem" : (message.kind === "sticker" ? "Figurinha" : message.content.trim())
    || { image: "📷 Foto", video: "🎥 Vídeo", audio: "🎤 Mensagem de voz", file: `📄 ${message.attachments?.[0]?.originalName || "Documento"}` }[kind]
    || "Nova mensagem";
  push(conversation.members.filter((member) => member.id !== sender.id).map((member) => member.id), {
    title,
    body: isGroup ? `${sender.display_name}: ${body}` : body,
    icon: (isGroup ? conversation.avatarUrl : sender.avatar_url) || "/icons/icon-192.png",
    tag: conversation.id,
    conversationId: conversation.id
  });
  return full;
}
