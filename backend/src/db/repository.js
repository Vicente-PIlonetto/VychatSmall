import fs from "node:fs";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { db, messagePublic, userPublic } from "./database.js";

export { userPublic };

export function findUserByUsername(username) {
  return db.prepare("SELECT * FROM users WHERE username = ? AND deleted_at IS NULL").get(username);
}

export function findUserById(id) {
  return db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").get(id);
}

export function createUser({ username, displayName, password, role = "user" }) {
  const id = uuid();
  db.prepare(`
    INSERT INTO users (id, username, display_name, password_hash, role)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, username.trim(), displayName?.trim() || username.trim(), bcrypt.hashSync(password, 12), role);
  return userPublic(findUserById(id));
}

export function listUsers() {
  return db.prepare("SELECT * FROM users WHERE deleted_at IS NULL ORDER BY username").all().map(userPublic);
}

export function updateUser(id, payload) {
  const current = findUserById(id);
  if (!current) return null;
  db.prepare(`
    UPDATE users
    SET display_name = ?, role = ?, active = ?, avatar_url = ?
    WHERE id = ?
  `).run(
    payload.displayName ?? current.display_name,
    payload.role ?? current.role,
    payload.active === undefined ? current.active : Number(Boolean(payload.active)),
    payload.avatarUrl ?? current.avatar_url,
    id
  );
  if (payload.password) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(payload.password, 12), id);
  }
  return userPublic(findUserById(id));
}

export function deleteUser(id) {
  const current = db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!current) return null;
  const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 AND deleted_at IS NULL").get().count;
  if (current.role === "admin" && activeAdmins <= 1) return { error: "Não é permitido apagar o último admin ativo." };
  const directConversations = db.prepare(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.type = 'direct' AND cm.user_id = ?
  `).all(id);
  const directConversationIds = directConversations.map((row) => row.id);
  const directAttachments = directConversationIds.length
    ? db.prepare(`
        SELECT a.path
        FROM attachments a
        JOIN messages m ON m.id = a.message_id
        WHERE m.conversation_id IN (${directConversationIds.map(() => "?").join(",")})
      `).all(...directConversationIds)
    : [];

  const tx = db.transaction(() => {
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
  });
  tx();
  directAttachments.forEach((file) => {
    if (!file.path) return;
    try {
      fs.rmSync(file.path, { force: true });
    } catch {
      // O banco já foi limpo; falha de arquivo não deve bloquear a remoção da conta.
    }
  });
  return { ok: true };
}

export function listConversationsForUser(userId) {
  const rows = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
      (SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
      AND NOT EXISTS (
        SELECT 1
        FROM conversation_members dcm
        JOIN users du ON du.id = dcm.user_id
        WHERE dcm.conversation_id = c.id
          AND c.type = 'direct'
          AND (du.deleted_at IS NOT NULL OR du.role = 'admin' OR du.username = 'admin')
      )
    ORDER BY c.created_at DESC
  `).all(userId);

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    avatarUrl: row.avatar_url,
    createdBy: row.created_by,
    messageCount: row.message_count,
    lastMessage: row.last_message
  }));
}

export function listVisibleGroups(userId) {
  const rows = db.prepare(`
    SELECT c.*,
      EXISTS(SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = ?) AS is_member,
      (SELECT status FROM group_join_requests r WHERE r.conversation_id = c.id AND r.user_id = ?) AS request_status,
      (SELECT COUNT(*) FROM conversation_members cm WHERE cm.conversation_id = c.id) AS member_count,
      CASE WHEN c.created_by = ? THEN (SELECT COUNT(*) FROM group_join_requests r WHERE r.conversation_id = c.id AND r.status = 'pending') ELSE 0 END AS pending_request_count,
      (SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
    FROM conversations c
    WHERE c.type = 'group'
    ORDER BY c.created_at DESC
  `).all(userId, userId, userId);

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    avatarUrl: row.avatar_url,
    createdBy: row.created_by,
    isMember: Boolean(row.is_member),
    requestStatus: row.request_status || null,
    memberCount: row.member_count,
    pendingRequestCount: row.pending_request_count,
    lastMessage: row.last_message
  }));
}

export function createConversation({ type, title, memberIds, createdBy, avatarUrl = null }) {
  const id = uuid();
  const uniqueMembers = [...new Set([createdBy, ...memberIds])];
  const tx = db.transaction(() => {
    db.prepare("INSERT INTO conversations (id, type, title, avatar_url, created_by) VALUES (?, ?, ?, ?, ?)").run(id, type, title || null, avatarUrl, createdBy);
    const insertMember = db.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?)");
    uniqueMembers.forEach((userId) => insertMember.run(id, userId, type === "group" && userId === createdBy ? "admin" : "member"));
  });
  tx();
  return getConversation(id, createdBy);
}

export function ensureDirectConversation(userA, userB) {
  const other = findUserById(userB);
  if (!other || other.role === "admin" || other.username === "admin") return null;
  const existing = db.prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
    JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
    WHERE c.type = 'direct'
    LIMIT 1
  `).get(userA, userB);
  if (existing) return getConversation(existing.id, userA);
  return createConversation({ type: "direct", title: other?.display_name || "Conversa", memberIds: [userB], createdBy: userA });
}

export function getConversation(id, userId) {
  const row = db.prepare(`
    SELECT c.* FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.id = ? AND cm.user_id = ?
      AND NOT EXISTS (
        SELECT 1
        FROM conversation_members dcm
        JOIN users du ON du.id = dcm.user_id
        WHERE dcm.conversation_id = c.id
          AND c.type = 'direct'
          AND (du.deleted_at IS NOT NULL OR du.role = 'admin' OR du.username = 'admin')
      )
  `).get(id, userId);
  if (!row) return null;
  const members = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url, u.role, u.active, u.auth_provider, u.deleted_at
      , cm.role AS group_role
    FROM users u
    JOIN conversation_members cm ON cm.user_id = u.id
    WHERE cm.conversation_id = ?
    ORDER BY u.display_name
  `).all(id).map((row) => ({ ...userPublic(row), groupRole: row.group_role }));
  return { id: row.id, type: row.type, title: row.title, avatarUrl: row.avatar_url, createdBy: row.created_by, members };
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

export function requestGroupJoin(conversationId, userId) {
  const group = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!group) return null;
  if (isMember(conversationId, userId)) return { status: "member" };
  const existing = db.prepare("SELECT * FROM group_join_requests WHERE conversation_id = ? AND user_id = ?").get(conversationId, userId);
  if (existing) {
    db.prepare("UPDATE group_join_requests SET status = 'pending', decided_at = NULL, decided_by = NULL WHERE id = ?").run(existing.id);
    return { status: "pending" };
  }
  db.prepare("INSERT INTO group_join_requests (id, conversation_id, user_id) VALUES (?, ?, ?)").run(uuid(), conversationId, userId);
  return { status: "pending" };
}

export function listGroupJoinRequests(conversationId, adminId) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  return db.prepare(`
    SELECT r.id, r.status, r.created_at, u.id AS user_id, u.username, u.display_name, u.avatar_url, u.role, u.active, u.auth_provider
    FROM group_join_requests r
    JOIN users u ON u.id = r.user_id
    WHERE r.conversation_id = ? AND r.status = 'pending'
    ORDER BY r.created_at ASC
  `).all(conversationId).map((row) => ({
    id: row.id,
    status: row.status,
    createdAt: row.created_at,
    user: userPublic({
      id: row.user_id,
      username: row.username,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      role: row.role,
      active: row.active,
      auth_provider: row.auth_provider
    })
  }));
}

export function decideGroupJoinRequest(requestId, adminId, approve) {
  const request = db.prepare(`
    SELECT r.*, c.created_by FROM group_join_requests r
    JOIN conversations c ON c.id = r.conversation_id
    WHERE r.id = ?
  `).get(requestId);
  if (!request || request.created_by !== adminId) return null;
  const tx = db.transaction(() => {
    db.prepare("UPDATE group_join_requests SET status = ?, decided_at = CURRENT_TIMESTAMP, decided_by = ? WHERE id = ?")
      .run(approve ? "approved" : "rejected", adminId, requestId);
    if (approve) {
      db.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')")
        .run(request.conversation_id, request.user_id);
    }
  });
  tx();
  return { ok: true, conversationId: request.conversation_id, userId: request.user_id, approved: approve };
}

export function updateGroup(conversationId, adminId, payload) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  const current = db.prepare("SELECT * FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!current) return null;
  db.prepare("UPDATE conversations SET title = ?, avatar_url = ? WHERE id = ?")
    .run(payload.title ?? current.title, payload.avatarUrl ?? current.avatar_url, conversationId);
  return getConversation(conversationId, adminId);
}

export function deleteGroup(conversationId, adminId) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  const group = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'group'").get(conversationId);
  if (!group) return null;
  const attachments = db.prepare(`
    SELECT a.path
    FROM attachments a
    JOIN messages m ON m.id = a.message_id
    WHERE m.conversation_id = ?
  `).all(conversationId);
  db.prepare("DELETE FROM conversations WHERE id = ?").run(conversationId);
  attachments.forEach((file) => {
    if (!file.path) return;
    try {
      fs.rmSync(file.path, { force: true });
    } catch {
      // A conversa já foi apagada; falha de arquivo não deve impedir a exclusão do grupo.
    }
  });
  return { ok: true, conversationId };
}

export function addGroupMember(conversationId, adminId, userId) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  db.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')")
    .run(conversationId, userId);
  db.prepare("DELETE FROM group_join_requests WHERE conversation_id = ? AND user_id = ?").run(conversationId, userId);
  return getConversation(conversationId, adminId);
}

export function setGroupMemberRole(conversationId, adminId, userId, role) {
  if (!isGroupAdmin(conversationId, adminId)) return null;
  if (!["admin", "member"].includes(role)) return null;
  const admins = db.prepare("SELECT COUNT(*) AS count FROM conversation_members WHERE conversation_id = ? AND role = 'admin'").get(conversationId).count;
  const current = db.prepare("SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?").get(conversationId, userId);
  if (!current) return null;
  if (current.role === "admin" && role === "member" && admins <= 1) return { error: "O grupo precisa manter pelo menos um admin." };
  db.prepare("UPDATE conversation_members SET role = ? WHERE conversation_id = ? AND user_id = ?").run(role, conversationId, userId);
  return getConversation(conversationId, adminId);
}

export function listUsersOutsideGroup(conversationId) {
  return db.prepare(`
    SELECT * FROM users
    WHERE active = 1
      AND username != 'admin'
      AND id NOT IN (SELECT user_id FROM conversation_members WHERE conversation_id = ?)
    ORDER BY display_name
  `).all(conversationId).map(userPublic);
}

export function listMessages(conversationId, userId) {
  if (!isMember(conversationId, userId)) return null;
  return db.prepare(`
    SELECT m.*, u.display_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.conversation_id = ?
    ORDER BY m.created_at ASC
  `).all(conversationId).map(messagePublic);
}

export function createMessage({ conversationId, senderId, content, replyToMessageId, attachments = [] }) {
  const messageId = uuid();
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, reply_to_message_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(messageId, conversationId, senderId, content || "", replyToMessageId || null);
    const insertAttachment = db.prepare(`
      INSERT INTO attachments (id, message_id, original_name, stored_name, mime_type, size, path)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    attachments.forEach((file) => {
      insertAttachment.run(uuid(), messageId, file.originalname, file.filename, file.mimetype, file.size, file.path);
    });
  });
  tx();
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
  if (!current || current.sender_id !== userId) return null;
  const tx = db.transaction(() => {
    db.prepare("INSERT INTO message_edits (id, message_id, previous_content) VALUES (?, ?, ?)").run(uuid(), messageId, current.content);
    db.prepare("UPDATE messages SET content = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ?").run(content, messageId);
  });
  tx();
  return getMessage(messageId);
}

export function getAttachment(id) {
  return db.prepare("SELECT * FROM attachments WHERE id = ?").get(id);
}
