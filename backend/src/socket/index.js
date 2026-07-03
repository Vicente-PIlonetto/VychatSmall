import { Server } from "socket.io";
import { socketAuth } from "../middleware/auth.js";
import { getConversation, listConversationsForUser, userPublic } from "../db/repository.js";

const online = new Map();

function onlineUsers() {
  return [...online.values()].map(({ user }) => userPublic(user));
}

export function attachSocket(server) {
  const io = new Server(server, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 1e8
  });

  io.use(socketAuth);

  io.on("connection", (socket) => {
    online.set(socket.user.id, { user: socket.user, socketId: socket.id });
    socket.join(`user:${socket.user.id}`);
    listConversationsForUser(socket.user.id).forEach((conversation) => socket.join(conversation.id));
    io.emit("presence:update", onlineUsers());

    socket.on("conversation:join", ({ conversationId }, ack) => {
      const conversation = getConversation(conversationId, socket.user.id);
      if (!conversation) return ack?.({ ok: false });
      socket.join(conversationId);
      ack?.({ ok: true });
    });

    // Sinalização WebRTC: o áudio trafega P2P; o servidor só encaminha metadados.
    socket.on("call:offer", ({ toUserId, conversationId, offer }) => {
      io.to(`user:${toUserId}`).emit("call:offer", { fromUser: userPublic(socket.user), conversationId, offer });
    });
    socket.on("call:answer", ({ toUserId, answer }) => {
      io.to(`user:${toUserId}`).emit("call:answer", { fromUser: userPublic(socket.user), answer });
    });
    socket.on("call:ice-candidate", ({ toUserId, candidate }) => {
      io.to(`user:${toUserId}`).emit("call:ice-candidate", { fromUser: userPublic(socket.user), candidate });
    });
    socket.on("call:end", ({ toUserId }) => {
      io.to(`user:${toUserId}`).emit("call:end", { fromUser: userPublic(socket.user) });
    });

    socket.on("disconnect", () => {
      online.delete(socket.user.id);
      io.emit("presence:update", onlineUsers());
    });
  });

  return io;
}
