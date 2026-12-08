import { v4 as uuid } from "uuid";
import { db } from "../db/database.js";
import { getConversation, getMessage, isMember, memberIdsOf, userPublic } from "../db/repository.js";
import { sendPush } from "../push.js";
import { ensureChannelMember, isVoiceChannel } from "../db/channels.js";
import { createSoundThrottle, getSoundFile } from "../db/sounds.js";

/*
 * Salas de voz por conversa (estilo Discord). A mídia trafega direto entre os
 * participantes (WebRTC em malha); o servidor só guarda quem está na sala e
 * repassa a sinalização.
 */

export const MAX_PARTICIPANTS = 8;
const soundThrottle = createSoundThrottle({ windowMs: 10000, max: 4 });

// conversationId -> { startedAt, participants: Map<socketId, participant> }
const rooms = new Map();
// socketId -> conversationId
const socketRoom = new Map();

function roomState(conversationId) {
  const room = rooms.get(conversationId);
  if (!room) return { conversationId, participants: [], startedAt: null };
  return {
    conversationId,
    startedAt: room.startedAt,
    participants: [...room.participants.values()].map((item) => ({
      socketId: item.socketId,
      user: item.user,
      muted: item.muted,
      deafened: item.deafened,
      sharing: item.sharing,
      camera: item.camera,
      joinedAt: item.joinedAt
    }))
  };
}

function broadcastState(io, conversationId) {
  const state = roomState(conversationId);
  // Canais de voz são públicos: todo mundo vê quem está dentro.
  if (isVoiceChannel(conversationId)) return io.emit("voice:state", state);
  memberIdsOf(conversationId).forEach((userId) => io.to(`user:${userId}`).emit("voice:state", state));
}

function callMessage(io, conversationId, actorId, text) {
  if (isVoiceChannel(conversationId)) return;
  const id = uuid();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, sender_id, content, kind, ref_id, created_at)
    VALUES (?, ?, ?, ?, 'call', ?, ?)
  `).run(id, conversationId, actorId, text, conversationId, new Date().toISOString());
  const message = getMessage(id);
  io.to(conversationId).emit("message:new", message);
}

function durationLabel(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function leave(io, socket, { silent = false } = {}) {
  const conversationId = socketRoom.get(socket.id);
  if (!conversationId) return;
  socketRoom.delete(socket.id);
  socket.leave(`voice:${conversationId}`);
  const room = rooms.get(conversationId);
  if (!room) return;
  room.participants.delete(socket.id);
  io.to(`voice:${conversationId}`).emit("voice:peer-left", { socketId: socket.id });
  if (room.participants.size === 0) {
    rooms.delete(conversationId);
    if (!silent) callMessage(io, conversationId, socket.user.id, `encerrou a chamada · ${durationLabel(Date.now() - room.startedAt)}`);
  }
  broadcastState(io, conversationId);
}

export function voiceSnapshotFor(userId) {
  return [...rooms.keys()].filter((id) => isVoiceChannel(id) || isMember(id, userId)).map(roomState);
}

export function attachVoice(io, socket) {
  const user = socket.user;

  socket.emit("voice:all", voiceSnapshotFor(user.id));

  socket.on("voice:join", ({ conversationId } = {}, ack) => {
    if (conversationId && isVoiceChannel(conversationId)) ensureChannelMember(conversationId, user.id);
    const conversation = conversationId && getConversation(conversationId, user.id);
    if (!conversation) return ack?.({ error: "Conversa não encontrada." });
    let room = rooms.get(conversationId);
    if (room && room.participants.size >= MAX_PARTICIPANTS && !room.participants.has(socket.id)) {
      return ack?.({ error: `A chamada está cheia (máximo de ${MAX_PARTICIPANTS} pessoas).` });
    }
    // Uma chamada por vez: sai da anterior (inclusive de outra aba/aparelho).
    leave(io, socket);
    for (const [otherSocketId, otherRoomId] of socketRoom) {
      const participant = rooms.get(otherRoomId)?.participants.get(otherSocketId);
      if (participant?.user.id === user.id) io.to(otherSocketId).emit("voice:kicked", { reason: "Você entrou na chamada em outro aparelho." });
    }

    const isNew = !room;
    if (!room) {
      room = { startedAt: Date.now(), participants: new Map() };
      rooms.set(conversationId, room);
    }
    const existing = [...room.participants.values()].map((item) => ({ socketId: item.socketId, user: item.user }));
    room.participants.set(socket.id, {
      socketId: socket.id,
      user: userPublic(user),
      muted: false,
      deafened: false,
      sharing: false,
      camera: false,
      joinedAt: Date.now()
    });
    socketRoom.set(socket.id, conversationId);
    socket.join(`voice:${conversationId}`);
    ack?.({ ok: true, peers: existing, startedAt: room.startedAt });
    broadcastState(io, conversationId);

    if (isNew && !conversation.voiceOnly) {
      callMessage(io, conversationId, user.id, conversation.type === "group" ? "iniciou uma chamada de voz" : "ligou");
      const others = conversation.members.filter((member) => member.id !== user.id).map((member) => member.id);
      // 1:1 toca como ligação; em grupo aparece um convite para entrar.
      others.forEach((userId) => io.to(`user:${userId}`).emit("voice:ring", {
        conversationId,
        from: userPublic(user),
        group: conversation.type === "group" ? { title: conversation.title, avatarUrl: conversation.avatarUrl } : null
      }));
      sendPush(others, {
        title: conversation.type === "group" ? conversation.title : user.display_name,
        body: conversation.type === "group" ? `${user.display_name} iniciou uma chamada de voz` : "Chamada de voz",
        icon: "/icons/icon-192.png",
        tag: `call-${conversationId}`,
        conversationId
      });
    }
  });

  socket.on("voice:leave", () => leave(io, socket));

  socket.on("voice:decline", ({ conversationId } = {}) => {
    if (!conversationId || !isMember(conversationId, user.id)) return;
    io.to(`voice:${conversationId}`).emit("voice:declined", { conversationId, user: userPublic(user) });
  });

  socket.on("voice:update", (patch = {}) => {
    const conversationId = socketRoom.get(socket.id);
    const participant = conversationId && rooms.get(conversationId)?.participants.get(socket.id);
    if (!participant) return;
    ["muted", "deafened", "sharing", "camera"].forEach((key) => {
      if (typeof patch[key] === "boolean") participant[key] = patch[key];
    });
    broadcastState(io, conversationId);
  });

  // Soundboard: cada um toca o som localmente (sem passar pelo microfone).
  socket.on("voice:sound", ({ soundId } = {}) => {
    const conversationId = socketRoom.get(socket.id);
    const participant = conversationId && rooms.get(conversationId)?.participants.get(socket.id);
    if (!participant || participant.deafened || !getSoundFile(String(soundId || ""))) return;
    if (!soundThrottle(user.id)) return socket.emit("voice:sound-limited");
    io.to(`voice:${conversationId}`).emit("voice:sound", { soundId, userId: user.id, name: user.display_name });
  });

  // Sinalização WebRTC entre dois sockets da mesma sala.
  socket.on("voice:signal", ({ to, data } = {}) => {
    const conversationId = socketRoom.get(socket.id);
    if (!conversationId || socketRoom.get(to) !== conversationId) return;
    io.to(to).emit("voice:signal", { from: socket.id, user: userPublic(user), data });
  });

  socket.on("disconnect", () => leave(io, socket));
}
