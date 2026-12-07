import { v4 as uuid } from "uuid";
import { db, userPublic } from "./database.js";
import { getMessage, isGroupAdmin, isMember } from "./repository.js";

const nowIso = () => new Date().toISOString();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function taskPublic(row) {
  if (!row) return null;
  const assignee = row.assignee_id ? db.prepare("SELECT * FROM users WHERE id = ?").get(row.assignee_id) : null;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    title: row.title,
    notes: row.notes,
    status: row.status,
    dueDate: row.due_date,
    assignee: assignee ? userPublic(assignee) : null,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    sourceMessageId: row.source_message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    checklist: (() => {
      try {
        return JSON.parse(row.checklist || "[]");
      } catch {
        return [];
      }
    })()
  };
}

const SELECT = `
  SELECT t.*, u.display_name AS created_by_name,
    CASE WHEN c.type = 'group' THEN c.title ELSE NULL END AS conversation_title
  FROM tasks t
  JOIN users u ON u.id = t.created_by
  JOIN conversations c ON c.id = t.conversation_id
`;

export function getTask(id) {
  return taskPublic(db.prepare(`${SELECT} WHERE t.id = ?`).get(id));
}

export function listTasks(conversationId, userId) {
  if (!isMember(conversationId, userId)) return null;
  return db.prepare(`${SELECT} WHERE t.conversation_id = ? ORDER BY t.status = 'done', t.due_date IS NULL, t.due_date, t.created_at`)
    .all(conversationId).map(taskPublic);
}

export function listMyTasks(userId) {
  return db.prepare(`
    ${SELECT}
    JOIN conversation_members cm ON cm.conversation_id = t.conversation_id AND cm.user_id = ?
    WHERE t.assignee_id = ? AND (t.status != 'done' OR t.completed_at >= ?)
    ORDER BY t.status = 'done', t.due_date IS NULL, t.due_date, t.created_at
  `).all(userId, userId, new Date(Date.now() - 7 * 864e5).toISOString()).map(taskPublic);
}

function name(userId) {
  return db.prepare("SELECT display_name FROM users WHERE id = ?").get(userId)?.display_name || "alguém";
}

function taskEvent(conversationId, actorId, taskId, text) {
  const id = uuid();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, sender_id, content, kind, ref_id, created_at)
    VALUES (?, ?, ?, ?, 'task', ?, ?)
  `).run(id, conversationId, actorId, text, taskId, nowIso());
  return getMessage(id);
}

function validAssignee(conversationId, assigneeId) {
  return !assigneeId || isMember(conversationId, assigneeId);
}

export function createTask(conversationId, userId, payload) {
  if (!isMember(conversationId, userId)) return null;
  const title = String(payload.title || "").trim().slice(0, 200);
  if (!title) return { error: "Escreva o que precisa ser feito." };
  const assigneeId = payload.assigneeId || null;
  if (!validAssignee(conversationId, assigneeId)) return { error: "O responsável precisa participar da conversa." };
  const dueDate = DATE_RE.test(payload.dueDate || "") ? payload.dueDate : null;
  const id = uuid();
  const at = nowIso();
  let event;
  db.transaction(() => {
    db.prepare(`
      INSERT INTO tasks (id, conversation_id, title, notes, assignee_id, due_date, source_message_id, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, conversationId, title, String(payload.notes || "").slice(0, 2000), assigneeId, dueDate, payload.sourceMessageId || null, userId, at, at);
    const who = assigneeId ? (assigneeId === userId ? " para si" : ` para ${name(assigneeId)}`) : "";
    event = taskEvent(conversationId, userId, id, `criou a pendência “${title}”${who}`);
  })();
  return { task: getTask(id), event };
}

export function updateTask(taskId, userId, payload) {
  const current = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId);
  if (!current || !isMember(current.conversation_id, userId)) return null;
  const next = {
    title: payload.title !== undefined ? String(payload.title).trim().slice(0, 200) || current.title : current.title,
    notes: payload.notes !== undefined ? String(payload.notes).slice(0, 2000) : current.notes,
    assignee_id: payload.assigneeId !== undefined ? payload.assigneeId || null : current.assignee_id,
    due_date: payload.dueDate !== undefined ? (DATE_RE.test(payload.dueDate || "") ? payload.dueDate : null) : current.due_date,
    status: ["todo", "doing", "done"].includes(payload.status) ? payload.status : current.status,
    checklist: Array.isArray(payload.checklist)
      ? JSON.stringify(payload.checklist.slice(0, 50).map((item) => ({ id: String(item.id || Math.random()).slice(0, 40), text: String(item.text || "").slice(0, 200), done: Boolean(item.done) })).filter((item) => item.text))
      : current.checklist
  };
  if (!validAssignee(current.conversation_id, next.assignee_id)) return { error: "O responsável precisa participar da conversa." };
  const at = nowIso();
  let event = null;
  db.transaction(() => {
    db.prepare(`
      UPDATE tasks SET title = ?, notes = ?, assignee_id = ?, due_date = ?, status = ?, checklist = ?, updated_at = ?,
        completed_at = CASE WHEN ? = 'done' AND status != 'done' THEN ? WHEN ? != 'done' THEN NULL ELSE completed_at END,
        completed_by = CASE WHEN ? = 'done' AND status != 'done' THEN ? WHEN ? != 'done' THEN NULL ELSE completed_by END
      WHERE id = ?
    `).run(next.title, next.notes, next.assignee_id, next.due_date, next.status, next.checklist, at,
      next.status, at, next.status, next.status, userId, next.status, taskId);
    if (next.status === "done" && current.status !== "done") {
      event = taskEvent(current.conversation_id, userId, taskId, `concluiu “${next.title}”`);
    } else if (current.status === "done" && next.status !== "done") {
      event = taskEvent(current.conversation_id, userId, taskId, `reabriu “${next.title}”`);
    } else if (next.assignee_id !== current.assignee_id && next.assignee_id) {
      event = taskEvent(current.conversation_id, userId, taskId, `passou “${next.title}” para ${next.assignee_id === userId ? "si" : name(next.assignee_id)}`);
    }
  })();
  return { task: getTask(taskId), event, previousAssignee: current.assignee_id };
}

export function deleteTask(taskId, userId) {
  const current = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId);
  if (!current || !isMember(current.conversation_id, userId)) return null;
  if (current.created_by !== userId && !isGroupAdmin(current.conversation_id, userId)) {
    return { error: "Só quem criou a pendência ou um admin pode apagá-la." };
  }
  db.prepare("DELETE FROM tasks WHERE id = ?").run(taskId);
  return { ok: true, conversationId: current.conversation_id };
}

export function taskCounts(conversationId, userId) {
  const today = new Date().toISOString().slice(0, 10);
  return db.prepare(`
    SELECT
      SUM(status != 'done') AS open,
      SUM(status != 'done' AND assignee_id = ?) AS mine,
      SUM(status != 'done' AND due_date IS NOT NULL AND due_date < ?) AS late
    FROM tasks WHERE conversation_id = ?
  `).get(userId, today, conversationId);
}
