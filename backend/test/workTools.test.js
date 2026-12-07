import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

let f, w, dbh;
before(async () => {
  await setupTestEnv();
  w = await import("../src/db/workTools.js");
  dbh = (await import("../src/db/database.js")).db;
  f = await fixtures();
});

test("conversa nova começa sem ferramentas de trabalho", () => {
  assert.equal(f.repo.getConversation(f.group.id, f.admin.id).workTools, false);
  assert.equal(f.repo.listConversationsForUser(f.admin.id).find((c) => c.id === f.group.id).workTools, false);
});

test("membro comum de grupo não liga as ferramentas", () => {
  assert.equal(w.setWorkTools(f.group.id, f.member.id, true).status, 403);
});

test("admin de grupo liga e desliga", () => {
  assert.equal(w.setWorkTools(f.group.id, f.admin.id, true).workTools, true);
  assert.equal(f.repo.getConversation(f.group.id, f.member.id).workTools, true);
  assert.equal(w.setWorkTools(f.group.id, f.admin.id, false).workTools, false);
});

test("em conversa direta qualquer um muda", () => {
  assert.equal(w.setWorkTools(f.direct.id, f.member.id, true).workTools, true);
  w.setWorkTools(f.direct.id, f.member.id, false);
});

test("conversas que já usam pendências ficam com as ferramentas ligadas", async () => {
  const tasks = await import("../src/db/tasks.js");
  tasks.createTask(f.group.id, f.admin.id, { title: "Comprar pizza" });
  dbh.prepare("UPDATE conversations SET work_tools = 0").run();
  w.backfillWorkTools();
  assert.equal(f.repo.getConversation(f.group.id, f.admin.id).workTools, true);
  assert.equal(f.repo.getConversation(f.direct.id, f.admin.id).workTools, false);
});
