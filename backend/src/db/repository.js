import fs from "node:fs";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { NOT_EXPIRED, attachmentKind, db, isExpired, messagePublic, userPublic } from "./database.js";
import { removePreviewImages } from "./previewFiles.js";

export { userPublic };

export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETE_FOR_ALL_WINDOW_MS = 48 * 60 * 60 * 1000;
export const MAX_PINNED = 3;

const nowIso = () => new Date().toISOString();

// Conversas diretas com contas removidas ou com o admin do sistema ficam ocultas.
const HIDDEN_DIRECT = `
  NOT EXISTS (
    SELECT 1
    FROM conversation_members dcm
    JOIN users du ON du.id = dcm.user_id
    WHERE dcm.conversation_id = c.id
      AND c.type = 'direct'
      AND (du.deleted_at IS NOT NULL OR du.role = 'admin' OR du.username = 'admin')
  )
`;

const VISIBLE_TO_MEMBER = `
  NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = @userId)
  AND (cm.joined_at IS NULL OR m.created_at >= cm.joined_at)
  AND ${NOT_EXPIRED}
`;

/* ───────────── Usuários ───────────── */

export function findUserByUsername(username) {
  return db.prepare("SELECT * FROM users WHERE username = ? AND deleted_at IS NULL").get(username);
}

export function findUserById(id) {
  return db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").get(id);
}

/** Nomes usados como menção coletiva (@todos): não podem virar usuário. */
export const RESERVED_USERNAMES = ["todos", "all", "everyone", "here"];

export function createUser({ username, displayName, password, role = "user" }) {
  if (RESERVED_USERNAMES.includes(String(username || "").trim().toLowerCase())) throw new Error("Nome de usuário reservado.");
  const id = uuid();
  db.prepare(`
    INSERT INTO users (id, username, display_name, password_hash, role)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, username.trim(), displayName?.trim() || username.trim(), bcrypt.hashSync(password, 12), role);
  return userPublic(findUserById(id));
}

export function listUsers() {
  return db.prepare("SELECT * FROM users WHERE deleted_at IS NULL ORDER BY display_name COLLATE NOCASE").all().map(userPublic);
}

export function updateUser(id, payload) {
  const current = findUserById(id);
  if (!current) return null;
  db.prepare(`
    UPDATE users
    SET display_name = ?, role = ?, active = ?, avatar_url = ?, about = ?
    WHERE id = ?
  `).run(
    payload.displayName?.trim() || current.display_name,
    payload.role ?? current.role,
    payload.active === undefined ? current.active : Number(Boolean(payload.active)),
    payload.avatarUrl ?? current.avatar_url,
    payload.about === undefined ? current.about : String(payload.about).slice(0, 140),
    id
  );
  if (payload.color !== undefined) {
    const color = payload.color === null || payload.color === "" ? null : String(payload.color).toLowerCase();
    if (color !== null && !/^#[0-9a-f]{6}$/.test(color)) throw new Error("Cor inválida.");
    db.prepare("UPDATE users SET color = ? WHERE id = ?").run(color, id);
  }
  if (payload.coverUrl !== undefined) {
    db.prepare("UPDATE users SET cover_url = ? WHERE id = ?").run(payload.coverUrl || null, id);
  }
  if (payload.password) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(payload.password, 12), id);
  }
  return userPublic(findUserById(id));
}

export function touchLastSeen(userId) {
  const at = nowIso();
  db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(at, userId);
  return at;
}

export function deleteUser(id) {
  const current = db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!current) return null;
  const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 AND deleted_at IS NULL").get().count;
  if (current.role === "admin" && activeAdmins <= 1) return { error: "Não é permitido apagar o último admin ativo." };
  const directConversationIds = db.prepare(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.type = 'direct' AND cm.user_id = ?
  `).all(id).map((row) => row.id);
  const directAttachments = directConversationIds.length
    ? db.prepare(`
        SELECT a.path
        FROM attachments a
        JOIN messages m ON m.id = a.message_id
        WHERE m.conversation_id IN (${directConversationIds.map(() => "?").join(",")})
      `).all(...directConversationIds)
    : [];

  db.transaction(() => {
    if (directConversationIds.length) {
      db.prepare(`DELETE FROM conversations WHERE id IN (${directConversationIds.map(() => "?").join(",")})`).run(...directConversationIds);
    }
    db.prepare(`
      UPDATE users
      SET active = 0,
          role = 'user',
          username = ?,
          display_name = 'Usuário removido',
          deleted_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(`${current.username}__deleted__${current.id.slice(0, 8)}`, id);
  })();
  removeFiles(directAttachments);
  return { ok: true };
}

function removeFiles(rows) {
  rows.forEach((file) => {
    if (!file.path) return;
    try {
      fs.rmSync(file.path, { force: true });
    } catch {
      // O banco já foi limpo; falha ao remover o arquivo não bloqueia a operação.
    }
  });
}

/* ───────────── Conversas ───────────── */

function messageSummary(messageId) {
  if (!messageId) return null;
  const row = db.prepare(`
    SELECT m.id, m.sender_id, m.content, m.kind, m.created_at, m.deleted_at, u.display_name AS sender_name,
      (SELECT mime_type FROM attachments a WHERE a.message_id = m.id LIMIT 1) AS mime_type,
      (SELECT original_name FROM attachments a WHERE a.message_id = m.id LIMIT 1) AS file_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.id = ?
  `).get(messageId);
  if (!row) return null;
  return {
    id: row.id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    kind: row.kind,
    content: row.deleted_at ? "" : row.content,
    deleted: Boolean(row.deleted_at),
    attachmentKind: row.mime_type && !row.deleted_at ? attachmentKind(row.mime_type) : null,
    fileName: row.deleted_at ? null : row.file_name,
    createdAt: row.created_at
  };
}

function membersOf(conversationId) {
  return db.prepare(`
    SELECT u.*, cm.role AS group_role, cm.last_read_at, cm.last_delivered_at, cm.joined_at
    FROM users u
    JOIN conversation_members cm ON cm.user_id = u.id
    WHERE cm.conversation_id = ?
    ORDER BY cm.role = 'admin' DESC, u.display_name COLLATE NOCASE
  `).all(conversationId).map((row) => ({
    ...userPublic(row),
    groupRole: row.group_role,
    lastReadAt: row.last_read_at,
    lastDeliveredAt: row.last_delivered_at,
    joinedAt: row.joined_at
  }));
}

export function listConversationsForUser(userId) {
  const rows = db.prepare(`
    SELECT c.*, cm.role AS my_role, cm.pinned_at,
      (SELECT m.id FROM messages m
        WHERE m.conversation_id = c.id AND ${VISIBLE_TO_MEMBER}
        ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message_id,
      (SELECT COUNT(*) FROM messages m
        WHERE m.conversation_id = c.id
          AND m.sender_id != @userId
          AND m.kind IN ('text', 'task', 'sticker', 'poll')
          AND m.deleted_at IS NULL
          AND m.created_at > COALESCE(cm.last_read_at, '')
          AND ${VISIBLE_TO_MEMBER}) AS unread
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = @userId
    WHERE ${HIDDEN_DIRECT} AND COALESCE(c.voice_only, 0) = 0
  `).all({ userId });

  return rows.map((row) => {
    const lastMessage = messageSummary(row.last_message_id);
    if (lastMessage && lastMessage.senderId === userId && ["text", "sticker", "poll"].includes(lastMessage.kind)) {
      lastMessage.status = receiptStatus(row.id, userId, lastMessage.createdAt);
    }
    const peer = row.type === "direct"
      ? userPublic(db.prepare(`
          SELECT u.* FROM users u
          JOIN conversation_members cm ON cm.user_id = u.id
          WHERE cm.conversation_id = ? AND u.id != ?
        `).get(row.id, userId))
      : null;
    return {
      id: row.id,
      type: row.type,
      title: row.type === "direct" ? peer?.displayName : row.title,
      avatarUrl: row.type === "direct" ? peer?.avatarUrl : row.avatar_url,
      createdBy: row.created_by,
      peer,
      myRole: row.my_role,
      disappearingSeconds: row.disappearing_seconds || null,
      workTools: Boolean(row.work_tools),
      pinnedAt: row.pinned_at,
      unread: row.unread,
      lastMessage,
      updatedAt: lastMessage?.createdAt || row.created_at,
      tasks: taskCountsFor(row.id, userId),
      mentions: row.unread ? db.prepare(`
        SELECT COUNT(*) AS count FROM message_mentions mm JOIN messages m ON m.id = mm.message_id
        WHERE mm.user_id = ? AND m.conversation_id = ? AND m.deleted_at IS NULL AND m.created_at > COALESCE((SELECT last_read_at FROM conversation_members WHERE conversation_id = ? AND user_id = ?), '')
      `).get(userId, row.id, row.id, userId).count : 0
    };
  });
}

function taskCountsFor(conversationId, userId) {
  const today = new Date().toISOString().slice(0, 10);
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(status != 'done'), 0) AS open,
      COALESCE(SUM(status != 'done' AND assignee_id = ?), 0) AS mine,
      COALESCE(SUM(status != 'done' AND due_date IS NOT NULL AND due_date < ?), 0) AS late
    FROM tasks WHERE conversation_id = ?
  `).get(userId, today, conversationId);
  return row;
}

function receiptStatus(conversationId, senderId, createdAt) {
  const others = db.prepare(`
    SELECT last_read_at, last_delivered_at, joined_at FROM conversation_members
    WHERE conversation_id = ? AND user_id != ?
  `).all(conversationId, senderId).filter((member) => !member.joined_at || member.joined_at <= createdAt);
  if (others.length === 0) return "sent";
  if (others.every((member) => (member.last_read_at || "") >= createdAt)) return "read";
  if (others.every((member) => (member.last_delivered_at || "") >= createdAt)) return "delivered";
  return "sent";
}

export function getConversationSummary(conversationId, userId) {
  return listConversationsForUser(userId).find((item) => item.id === conversationId) || null;
}

export function listDiscoverableGroups(userId) {
  return db.prepare(`
    SELECT c.*,
      (SELECT status FROM group_join_requests r WHERE r.conversation_id = c.id AND r.user_id = ?) AS request_status,
      (SELECT COUNT(*) FROM conversation_members cm WHERE cm.conversation_id = c.id) AS member_count
    FROM conversations c
    WHERE c.type = 'group' AND COALESCE(c.voice_only, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = ?)
    ORDER BY c.title COLLATE NOCASE
  `).all(userId, userId).map((row) => ({
    id: row.id,
    title: row.title,
    avatarUrl: row.avatar_url,
    memberCount: row.member_count,
    requestStatus: row.request_status === "pending" ? "pending" : null
  }));
}

export function insertMember(conversationId, userId, role = "member") {
  const at = nowIso();
  db.prepare(`
    INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_at, last_delivered_at, joined_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(conversationId, userId, role, at, at, at);
}

export function createConversation({ type, title, memberIds, createdBy, avatarUrl = null }) {
  const id = uuid();
  const uniqueMembers = [...new Set([createdBy, ...memberIds])].filter((memberId) => {
    const user = findUserById(memberId);
    return user && user.active;
  });
  db.transaction(() => {
    db.prepare("INSERT INTO conversations (id, type, title, avatar_url, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, type, title?.trim() || null, avatarUrl, createdBy, nowIso());
    uniqueMembers.forEach((userId) => {
      if (type === "direct") {
        const at = nowIso();
        db.prepare(`
          INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_at, last_delivered_at)
          VALUES (?, ?, 'member', ?, ?)
        `).run(id, userId, at, at);
      } else {
        insertMember(id, userId, userId === createdBy ? "admin" : "member");
      }
    });
    if (type === "group") {
      addSystemMessage(id, createdBy, `criou o grupo "${title?.trim()}"`);
    }
  })();
  return getConversation(id, createdBy);
}

export function ensureDirectConversation(userA, userB) {
  const other = findUserById(userB);
  if (!other || !other.active || other.role === "admin" || other.username === "admin" || userA === userB) return null;
  const existing = db.prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
    JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
    WHERE c.type = 'direct'
    LIMIT 1
  `).get(userA, userB);
  if (existing) return getConversation(existing.id, userA);
  return createConversation({ type: "direct", title: null, memberIds: [userB], createdBy: userA });
}

export function getConversation(id, userId) {
  const row = db.prepare(`
    SELECT c.*, cm.role AS my_role FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.id = ? AND cm.user_id = ? AND ${HIDDEN_DIRECT}
  `).get(id, userId);
  if (!row) return null;
  const members = membersOf(id);
  const peer = row.type === "direct" ? members.find((member) => member.id !== userId) || null : null;
  return {
    id: row.id,
    type: row.type,
    title: row.type === "direct" ? peer?.displayName : row.title,
    avatarUrl: row.type === "direct" ? peer?.avatarUrl : row.avatar_url,
    createdBy: row.created_by,
    createdAt: row.created_at,
    voiceOnly: Boolean(row.voice_only),
    description: row.description || "",
    disappearingSeconds: row.disappearing_seconds || null,
    workTools: Boolean(row.work_tools),
    myRole: row.my_role,
    peer,
    members
  };
}

export function memberIdsOf(conversationId) {
  return db.prepare("SELECT user_id FROM conversation_members WHERE conversation_id = ?").all(conversationId).map((row) => row.user_id);
}

export function isMember(conversationId, userId) {
  return Boolean(db.prepare("SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?").get(conversationId, userId));
}

export function isGroupAdmin(conversationId, userId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.id = ? AND c.type = 'group' AND cm.user_id = ? AND cm.role = 'admin'
  `).get(conversationId, userId));
}

export function setPinned(conversationId, userId, pinned) {
  if (!isMember(conversationId, userId)) return null;
  if (pinned) {
    const count = db.prepare("SELECT COUNT(*) AS count FROM conversation_members WHERE user_id = ? AND pinned_at IS NOT NULL AND conversation_id != ?")
      .get(userId, conversationId).count;
    if (count >= MAX_PINNED) return { error: `Você só pode fixar até ${MAX_PINNED} conversas.` };
  }
  db.prepare("UPDATE conversation_members SET pinned_at = ? WHERE conversation_id = ? AND user_id = ?")
    .run(pinned ? nowIso() : null, conversationId, userId);
  return { ok: true };
}

export function markRead(conversationId, userId) {
  const at = nowIso();
  const result = db.prepare("UPDATE conversation_members SET last_read_at = ?, last_delivered_at = ? WHERE conversation_id = ? AND user_id = ?")
    .run(at, at, conversationId, userId);
  return result.changes ? at : null;
}

export function markDelivered(conversationId, userId) {
  const at = nowIso();
  const result = db.prepare(`
    UPDATE conversation_members SET last_delivered_at = ?
    WHERE conversation_id = ? AND user_id = ? AND (last_delivered_at IS NULL OR last_delivered_at < ?)
  `).run(at, conversationId, userId, at);
  return result.changes ? at : null;
}

/* ───────────── Grupos ───────────── */

function displayName(userId) {
  return db.prepare("SELECT display_name FROM users WHERE id = ?").get(userId)?.display_name || "Alguém";
}

export function addSystemMessage(conversationId, actorId, text) {
  const id = uuid();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, sender_id, content, kind, created_at)
    VALUES (?, ?, ?, ?, 'system', ?)
  `).run(id, conversationId, actorId, text, nowIso());
  return getMessage(id);
}

export function requestGroupJoin(conversationId, userId) {
  const group = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!group) return null;
  if (isMember(conversationId, userId)) return { status: "member" };
  const existing = db.prepare("SELECT * FROM group_join_requests WHERE conversation_id = ? AND user_id = ?").get(conversationId, userId);
  if (existing) {
    db.prepare("UPDATE group_join_requests SET status = 'pending', created_at = ?, decided_at = NULL, decided_by = NULL WHERE id = ?").run(nowIso(), existing.id);
  } else {
    db.prepare("INSERT INTO group_join_requests (id, conversation_id, user_id, created_at) VALUES (?, ?, ?, ?)").run(uuid(), conversationId, userId, nowIso());
  }
  return { status: "pending" };
}

export function cancelGroupJoin(conversationId, userId) {
  db.prepare("DELETE FROM group_join_requests WHERE conversation_id = ? AND user_id = ? AND status = 'pending'").run(conversationId, userId);
  return { status: null };
}

export function listGroupJoinRequests(conversationId, adminId) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  return db.prepare(`
    SELECT u.*, r.id AS request_id, r.status AS request_status, r.created_at AS requested_at
    FROM group_join_requests r
    JOIN users u ON u.id = r.user_id
    WHERE r.conversation_id = ? AND r.status = 'pending' AND u.deleted_at IS NULL
    ORDER BY r.created_at ASC
  `).all(conversationId).map((row) => ({
    id: row.request_id,
    status: row.request_status,
    createdAt: row.requested_at,
    user: userPublic(row)
  }));
}

export function decideGroupJoinRequest(requestId, adminId, approve) {
  const request = db.prepare("SELECT * FROM group_join_requests WHERE id = ? AND status = 'pending'").get(requestId);
  if (!request || !isGroupAdmin(request.conversation_id, adminId)) return null;
  let systemMessage = null;
  db.transaction(() => {
    db.prepare("UPDATE group_join_requests SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?")
      .run(approve ? "approved" : "rejected", nowIso(), adminId, requestId);
    if (approve) {
      insertMember(request.conversation_id, request.user_id);
      systemMessage = addSystemMessage(request.conversation_id, adminId, `aprovou a entrada de ${displayName(request.user_id)}`);
    }
  })();
  return { ok: true, conversationId: request.conversation_id, userId: request.user_id, approved: approve, systemMessage };
}

export function updateGroup(conversationId, adminId, payload) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  const current = db.prepare("SELECT * FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!current) return null;
  const title = payload.title?.trim() || current.title;
  const avatarUrl = payload.avatarUrl ?? current.avatar_url;
  const description = payload.description !== undefined ? String(payload.description).slice(0, 1000) : current.description;
  const systemMessages = [];
  db.transaction(() => {
    db.prepare("UPDATE conversations SET title = ?, avatar_url = ?, description = ? WHERE id = ?").run(title, avatarUrl, description, conversationId);
    if ((description || "") !== (current.description || "")) systemMessages.push(addSystemMessage(conversationId, adminId, "atualizou a descrição do grupo"));
    if (title !== current.title) systemMessages.push(addSystemMessage(conversationId, adminId, `mudou o nome do grupo para "${title}"`));
    if (avatarUrl !== current.avatar_url) systemMessages.push(addSystemMessage(conversationId, adminId, "mudou a imagem do grupo"));
  })();
  return { conversation: getConversation(conversationId, adminId), systemMessages };
}

export function deleteGroup(conversationId, adminId) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  const attachments = db.prepare(`
    SELECT a.path FROM attachments a
    JOIN messages m ON m.id = a.message_id
    WHERE m.conversation_id = ?
  `).all(conversationId);
  db.prepare("DELETE FROM conversations WHERE id = ? AND type = 'group'").run(conversationId);
  removeFiles(attachments);
  return { ok: true, conversationId };
}

export function addGroupMembers(conversationId, adminId, userIds = []) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  const added = [];
  db.transaction(() => {
    userIds.forEach((userId) => {
      const user = findUserById(userId);
      if (!user || !user.active || user.role === "admin" || isMember(conversationId, userId)) return;
      insertMember(conversationId, userId);
      db.prepare("DELETE FROM group_join_requests WHERE conversation_id = ? AND user_id = ?").run(conversationId, userId);
      added.push(userId);
    });
    if (added.length) {
      addSystemMessage(conversationId, adminId, `adicionou ${added.map(displayName).join(", ")}`);
    }
  })();
  return { conversation: getConversation(conversationId, adminId), added };
}

export function removeGroupMember(conversationId, adminId, userId) {
  if (!isGroupAdmin(conversationId, adminId) || adminId === userId) return null;
  if (!isMember(conversationId, userId)) return null;
  db.transaction(() => {
    db.prepare("DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?").run(conversationId, userId);
    addSystemMessage(conversationId, adminId, `removeu ${displayName(userId)}`);
  })();
  return { conversation: getConversation(conversationId, adminId) };
}

export function leaveGroup(conversationId, userId) {
  const group = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!group || !isMember(conversationId, userId)) return null;
  let deleted = false;
  db.transaction(() => {
    db.prepare("DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?").run(conversationId, userId);
    const remaining = db.prepare("SELECT user_id, role FROM conversation_members WHERE conversation_id = ? ORDER BY joined_at ASC").all(conversationId);
    if (remaining.length === 0) {
      db.prepare("DELETE FROM conversations WHERE id = ?").run(conversationId);
      deleted = true;
      return;
    }
    addSystemMessage(conversationId, userId, "saiu");
    // Como no WhatsApp: se o último admin sai, o membro mais antigo assume.
    if (!remaining.some((member) => member.role === "admin")) {
      db.prepare("UPDATE conversation_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?").run(conversationId, remaining[0].user_id);
    }
  })();
  return { ok: true, deleted };
}

export function setGroupMemberRole(conversationId, adminId, userId, role) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  if (!["admin", "member"].includes(role)) return null;
  const current = db.prepare("SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?").get(conversationId, userId);
  if (!current) return null;
  const admins = db.prepare("SELECT COUNT(*) AS count FROM conversation_members WHERE conversation_id = ? AND role = 'admin'").get(conversationId).count;
  if (current.role === "admin" && role === "member" && admins <= 1) return { error: "O grupo precisa ter pelo menos um admin." };
  db.prepare("UPDATE conversation_members SET role = ? WHERE conversation_id = ? AND user_id = ?").run(role, conversationId, userId);
  return getConversation(conversationId, adminId);
}

export function listUsersOutsideGroup(conversationId) {
  return db.prepare(`
    SELECT * FROM users
    WHERE active = 1 AND deleted_at IS NULL AND role != 'admin' AND username != 'admin'
      AND id NOT IN (SELECT user_id FROM conversation_members WHERE conversation_id = ?)
    ORDER BY display_name COLLATE NOCASE
  `).all(conversationId).map(userPublic);
}

/* ───────────── Mensagens ───────────── */

export function listMessages(conversationId, userId, { before = null, limit = 60 } = {}) {
  if (!isMember(conversationId, userId)) return null;
  const rows = db.prepare(`
    SELECT m.*, u.display_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = @userId
    WHERE m.conversation_id = @conversationId
      AND ${VISIBLE_TO_MEMBER}
      AND (@before IS NULL OR m.created_at < @before)
    ORDER BY m.created_at DESC, m.rowid DESC
    LIMIT @limit
  `).all({ conversationId, userId, before, limit });
  return { messages: rows.reverse().map(messagePublic), hasMore: rows.length === limit };
}

export function createMessage({ conversationId, senderId, content, replyToMessageId, attachments = [], kind = "text" }) {
  const messageId = uuid();
  const at = nowIso();
  const reply = replyToMessageId
    ? db.prepare(`SELECT id FROM messages m WHERE m.id = ? AND m.conversation_id = ? AND ${NOT_EXPIRED}`).get(replyToMessageId, conversationId)
    : null;
  db.transaction(() => {
    const ttl = db.prepare("SELECT disappearing_seconds FROM conversations WHERE id = ?").get(conversationId)?.disappearing_seconds;
    const expiresAt = ttl ? new Date(Date.parse(at) + ttl * 1000).toISOString() : null;
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, reply_to_message_id, kind, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(messageId, conversationId, senderId, content || "", reply?.id || null, kind === "sticker" ? "sticker" : "text", at, expiresAt);
    const insertAttachment = db.prepare(`
      INSERT INTO attachments (id, message_id, original_name, stored_name, mime_type, size, path)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    attachments.forEach((file) => {
      insertAttachment.run(uuid(), messageId, file.originalname, file.filename, file.mimetype, file.size, file.path);
    });
    db.prepare("UPDATE conversation_members SET last_read_at = ?, last_delivered_at = ? WHERE conversation_id = ? AND user_id = ?")
      .run(at, at, conversationId, senderId);
  })();
  return getMessage(messageId);
}

export function getMessage(id) {
  const row = db.prepare(`
    SELECT m.*, u.display_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.id = ?
  `).get(id);
  return messagePublic(row);
}

export function editMessage({ messageId, userId, content }) {
  const current = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!current || current.sender_id !== userId || current.kind !== "text" || current.deleted_at || isExpired(current)) return null;
  if (Date.now() - Date.parse(current.created_at) > EDIT_WINDOW_MS) {
    return { error: "Mensagens só podem ser editadas até 15 minutos após o envio." };
  }
  const text = String(content || "").trim();
  if (!text) return { error: "A mensagem não pode ficar vazia." };
  if (text === current.content) return getMessage(messageId);
  db.transaction(() => {
    db.prepare("INSERT INTO message_edits (id, message_id, previous_content, edited_at) VALUES (?, ?, ?, ?)").run(uuid(), messageId, current.content, nowIso());
    db.prepare("UPDATE messages SET content = ?, edited_at = ? WHERE id = ?").run(text, nowIso(), messageId);
  })();
  return getMessage(messageId);
}

export function deleteMessage({ messageId, userId, scope }) {
  const current = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!current || !isMember(current.conversation_id, userId)) return null;

  if (scope === "me") {
    db.prepare("INSERT OR IGNORE INTO message_hidden (message_id, user_id) VALUES (?, ?)").run(messageId, userId);
    return { scope: "me", messageId, conversationId: current.conversation_id };
  }

  if (!["text", "sticker", "poll"].includes(current.kind) || current.deleted_at) return { error: "Essa mensagem não pode ser apagada para todos." };
  const ownWithinWindow = current.sender_id === userId && Date.now() - Date.parse(current.created_at) <= DELETE_FOR_ALL_WINDOW_MS;
  if (!ownWithinWindow && !isGroupAdmin(current.conversation_id, userId)) {
    return { error: "Só é possível apagar para todos as suas mensagens enviadas nas últimas 48 horas." };
  }
  const files = db.prepare("SELECT path FROM attachments WHERE message_id = ?").all(messageId);
  db.transaction(() => {
    db.prepare("UPDATE messages SET content = '', link_preview = NULL, deleted_at = ? WHERE id = ?").run(nowIso(), messageId);
    db.prepare("DELETE FROM attachments WHERE message_id = ?").run(messageId);
    db.prepare("DELETE FROM message_reactions WHERE message_id = ?").run(messageId);
  })();
  removeFiles(files);
  removePreviewImages([messageId]);
  return { scope: "all", message: getMessage(messageId) };
}

export function reactToMessage({ messageId, userId, emoji }) {
  const current = db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
  if (!current || current.deleted_at || isExpired(current) || !["text", "sticker"].includes(current.kind) || !isMember(current.conversation_id, userId)) return null;
  const existing = db.prepare("SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?").get(messageId, userId);
  if (!emoji || existing?.emoji === emoji) {
    db.prepare("DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?").run(messageId, userId);
  } else {
    db.prepare(`
      INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at
    `).run(messageId, userId, String(emoji).slice(0, 16), nowIso());
  }
  return getMessage(messageId);
}

export function getAttachment(id) {
  return db.prepare(`
    SELECT a.*, m.conversation_id FROM attachments a
    JOIN messages m ON m.id = a.message_id
    WHERE a.id = ? AND ${NOT_EXPIRED}
  `).get(id);
}
