import { Server } from "socket.io";
import { socketAuth } from "../middleware/auth.js";
import { attachVoice } from "./voice.js";
import {
  isMember,
  listConversationsForUser,
  markDelivered,
  markRead,
  memberIdsOf,
  touchLastSeen,
  userPublic
} from "../db/repository.js";

// userId -> quantidade de abas/dispositivos conectados
const connections = new Map();

export function onlineUserIds() {
  return [...connections.keys()];
}

export function isOnline(userId) {
  return connections.has(userId);
}

/** Coloca todos os sockets dos membros na sala da conversa e avisa que algo mudou. */
export function syncConversation(io, conversationId, extraUserIds = []) {
  const memberIds = memberIdsOf(conversationId);
  memberIds.forEach((userId) => io.in(`user:${userId}`).socketsJoin(conversationId));
  [...new Set([...memberIds, ...extraUserIds])].forEach((userId) => {
    io.to(`user:${userId}`).emit("conversation:changed", { conversationId });
  });
}

export function detachUser(io, conversationId, userId) {
  io.in(`user:${userId}`).socketsLeave(conversationId);
  io.to(`user:${userId}`).emit("conversation:removed", { conversationId });
}

export function attachSocket(server) {
  const io = new Server(server, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 1e8
  });

  io.use(socketAuth);

  io.on("connection", (socket) => {
    const user = socket.user;
    connections.set(user.id, (connections.get(user.id) || 0) + 1);
    socket.join(`user:${user.id}`);

    // Ao conectar, tudo que estava pendente passa a "entregue".
    listConversationsForUser(user.id).forEach((conversation) => {
      socket.join(conversation.id);
      const at = markDelivered(conversation.id, user.id);
      if (at) socket.to(conversation.id).emit("receipt", { conversationId: conversation.id, userId: user.id, deliveredAt: at });
    });
    io.emit("presence", { userId: user.id, online: true });
    socket.emit("presence:list", onlineUserIds());

    socket.on("conversation:delivered", ({ conversationId } = {}) => {
      if (!isMember(conversationId, user.id)) return;
      const at = markDelivered(conversationId, user.id);
      if (at) socket.to(conversationId).emit("receipt", { conversationId, userId: user.id, deliveredAt: at });
    });

    socket.on("conversation:read", ({ conversationId } = {}) => {
      if (!isMember(conversationId, user.id)) return;
      const at = markRead(conversationId, user.id);
      if (!at) return;
      socket.to(conversationId).emit("receipt", { conversationId, userId: user.id, deliveredAt: at, readAt: at });
      io.to(`user:${user.id}`).emit("conversation:read-self", { conversationId });
    });

    socket.on("typing", ({ conversationId, typing, recording } = {}) => {
      if (!conversationId || !isMember(conversationId, user.id)) return;
      socket.to(conversationId).emit("typing", {
        conversationId,
        userId: user.id,
        name: user.display_name,
        typing: Boolean(typing),
        recording: Boolean(recording)
      });
    });

    attachVoice(io, socket);

    socket.on("disconnect", () => {
      const remaining = (connections.get(user.id) || 1) - 1;
      if (remaining > 0) {
        connections.set(user.id, remaining);
        return;
      }
      connections.delete(user.id);
      const lastSeenAt = touchLastSeen(user.id);
      io.emit("presence", { userId: user.id, online: false, lastSeenAt });
    });
  });

  return io;
}
