import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setupTestEnv, fixtures } from "./helpers.js";

let db, usage;
before(async () => {
  await setupTestEnv();
  ({ db } = await import("../src/db/database.js"));
  usage = await import("../src/db/usage.js");
});

function message(conversationId, senderId, createdAt, kind = "text") {
  db.prepare("INSERT INTO messages (id, conversation_id, sender_id, content, created_at, kind, forwarded, reply_expired) VALUES (?, ?, ?, 'x', ?, ?, 0, 0)")
    .run(randomUUID(), conversationId, senderId, createdAt, kind);
}

test("fuso de Brasília é -180 minutos", () => {
  assert.equal(usage.tzShiftMinutes(new Date("2026-12-08T12:00:00Z"), "America/Sao_Paulo"), -180);
  assert.equal(usage.tzShiftMinutes(new Date("2026-07-08T12:00:00Z"), "UTC"), 0);
});

test("conta por dia e hora no fuso local, sem mensagens de sistema", async () => {
  const { admin, member, group } = await fixtures();
  const now = new Date("2026-12-08T15:00:00Z"); // 12h em Brasília
  // 01:30 UTC do dia 8 = 22:30 do dia 7 em Brasília
  message(group.id, admin.id, "2026-12-08T01:30:00.000Z");
  message(group.id, admin.id, "2026-12-08T13:10:00.000Z");
  message(group.id, member.id, "2026-12-08T13:20:00.000Z");
  message(group.id, member.id, "2026-12-08T13:30:00.000Z", "system");
  message(group.id, member.id, "2026-12-08T13:40:00.000Z", "call");
  message(group.id, member.id, "2026-10-01T13:00:00.000Z"); // fora dos 30 dias

  const report = usage.usageReport({ now });
  assert.equal(report.perDay.length, 30);
  assert.equal(report.today, "2026-12-08");
  const byDay = Object.fromEntries(report.perDay.map((row) => [row.day, row.messages]));
  assert.equal(byDay["2026-12-07"], 1, "22:30 local fica no dia 7");
  assert.equal(byDay["2026-12-08"], 2);
  assert.equal(report.totals.today, 2);
  assert.equal(report.totals.period, 3);
  assert.equal(report.perHour[22].messages, 1);
  assert.equal(report.perHour[10].messages, 2, "13h UTC = 10h em Brasília");
  assert.equal(report.perHour.length, 24);
});

test("ranking de quem mais conversa", async () => {
  const { admin, member, group } = await fixtures();
  const now = new Date("2026-12-20T15:00:00Z");
  for (let i = 0; i < 3; i += 1) message(group.id, member.id, `2026-12-19T1${i}:00:00.000Z`);
  message(group.id, admin.id, "2026-12-19T12:00:00.000Z");
  const report = usage.usageReport({ now });
  const mine = report.people.filter((person) => person.id === member.id || person.id === admin.id);
  assert.deepEqual(mine.map((person) => [person.displayName, person.messages, person.week]), [["Beto", 3, 3], ["Ana", 1, 1]]);
  assert.equal(report.totals.activeWeek >= 2, true);
});
