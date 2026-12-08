import { db } from "./db/database.js";
import { sendPush } from "./push.js";

/*
 * Resumo diário das pendências: uma notificação por pessoa, no horário local
 * configurado (padrão 9h de Brasília), com o que vence hoje e o que atrasou.
 */

const TZ = process.env.REMINDER_TZ || "America/Sao_Paulo";
const HOUR = Number(process.env.REMINDER_HOUR || 9);

db.exec(`
  CREATE TABLE IF NOT EXISTS reminders_sent (
    user_id TEXT NOT NULL,
    day TEXT NOT NULL,
    kind TEXT NOT NULL,
    PRIMARY KEY (user_id, day, kind)
  );
`);

function localParts(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24 };
}

export function runReminders() {
  const { day, hour } = localParts();
  if (hour < HOUR) return;
  const rows = db.prepare(`
    SELECT t.assignee_id AS user_id,
      SUM(t.due_date = @day) AS today,
      SUM(t.due_date < @day) AS late,
      GROUP_CONCAT(CASE WHEN t.due_date <= @day THEN t.title END, ' · ') AS titles
    FROM tasks t
    JOIN users u ON u.id = t.assignee_id AND u.active = 1 AND u.deleted_at IS NULL
    WHERE t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date <= @day
    GROUP BY t.assignee_id
  `).all({ day });
  rows.forEach((row) => {
    const sent = db.prepare("INSERT OR IGNORE INTO reminders_sent (user_id, day, kind) VALUES (?, ?, 'daily')").run(row.user_id, day);
    if (!sent.changes) return;
    const pieces = [];
    if (row.today) pieces.push(`${row.today} para hoje`);
    if (row.late) pieces.push(`${row.late} ${row.late === 1 ? "atrasada" : "atrasadas"}`);
    sendPush([row.user_id], {
      title: `Pendências: ${pieces.join(" e ")}`,
      body: (row.titles || "").slice(0, 180),
      icon: "/icons/icon-192.png",
      tag: `reminder-${day}`,
      url: "/?view=tasks"
    });
  });
}

export function startReminders() {
  runReminders();
  setInterval(runReminders, 10 * 60 * 1000);
}
