import { db } from "./database.js";

/*
 * Números de uso para o painel do admin. Só contagens: nada do conteúdo das
 * conversas sai daqui. Os dias seguem o fuso de Brasília (o mesmo dos lembretes).
 */

const TZ = process.env.REMINDER_TZ || "America/Sao_Paulo";
const DAY = 24 * 3600e3;
const PEOPLE_KINDS = "m.kind NOT IN ('system', 'call')"; // o que alguém escreveu ou mandou

/** Diferença do fuso em minutos (ex.: -180 para Brasília), para o SQLite. */
export function tzShiftMinutes(date = new Date(), timeZone = TZ) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).formatToParts(date).map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

function localDay(date, shift) {
  return new Date(date.getTime() + shift * 60000).toISOString().slice(0, 10);
}

export function usageReport({ days = 30, now = new Date() } = {}) {
  const shift = tzShiftMinutes(now);
  const modifier = `${shift >= 0 ? "+" : ""}${shift} minutes`;
  const today = localDay(now, shift);
  const firstDay = localDay(new Date(now.getTime() - (days - 1) * DAY), shift);
  // Começo do primeiro dia local, em UTC.
  const since = new Date(Date.parse(`${firstDay}T00:00:00.000Z`) - shift * 60000).toISOString();
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const params = { since, modifier, weekAgo };

  const counted = Object.fromEntries(db.prepare(`
    SELECT date(m.created_at, @modifier) AS day, COUNT(*) AS n
    FROM messages m WHERE m.created_at >= @since AND ${PEOPLE_KINDS}
    GROUP BY day
  `).all(params).map((row) => [row.day, row.n]));
  const perDay = [];
  for (let index = days - 1; index >= 0; index -= 1) {
    const day = localDay(new Date(now.getTime() - index * DAY), shift);
    perDay.push({ day, messages: counted[day] || 0 });
  }

  const hours = Object.fromEntries(db.prepare(`
    SELECT CAST(strftime('%H', m.created_at, @modifier) AS INTEGER) AS hour, COUNT(*) AS n
    FROM messages m WHERE m.created_at >= @since AND ${PEOPLE_KINDS}
    GROUP BY hour
  `).all(params).map((row) => [row.hour, row.n]));
  const perHour = Array.from({ length: 24 }, (_, hour) => ({ hour, messages: hours[hour] || 0 }));

  const people = db.prepare(`
    SELECT u.id, u.display_name, u.username, u.avatar_url, u.last_seen_at,
      COUNT(m.id) AS messages,
      SUM(m.created_at >= @weekAgo) AS week
    FROM users u
    JOIN messages m ON m.sender_id = u.id AND m.created_at >= @since AND ${PEOPLE_KINDS}
    WHERE u.deleted_at IS NULL
    GROUP BY u.id ORDER BY messages DESC LIMIT 12
  `).all(params).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    username: row.username,
    avatarUrl: row.avatar_url,
    lastSeenAt: row.last_seen_at,
    messages: row.messages,
    week: row.week || 0
  }));

  const activeWeek = db.prepare(`
    SELECT COUNT(DISTINCT m.sender_id) AS n FROM messages m WHERE m.created_at >= @weekAgo AND ${PEOPLE_KINDS}
  `).get(params).n;
  const openedWeek = db.prepare("SELECT COUNT(*) AS n FROM users WHERE active = 1 AND deleted_at IS NULL AND last_seen_at >= ?").get(weekAgo).n;
  const accounts = db.prepare("SELECT COUNT(*) AS n FROM users WHERE active = 1 AND deleted_at IS NULL AND role != 'admin'").get().n;
  const sum = (list) => list.reduce((total, item) => total + item.messages, 0);

  return {
    days,
    today,
    totals: {
      today: perDay[perDay.length - 1].messages,
      week: sum(perDay.slice(-7)),
      period: sum(perDay),
      activeWeek,
      openedWeek,
      accounts
    },
    perDay,
    perHour,
    people
  };
}
