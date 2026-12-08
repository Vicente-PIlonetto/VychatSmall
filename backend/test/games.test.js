import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

let games, db;
before(async () => {
  await setupTestEnv();
  ({ db } = await import("../src/db/database.js"));
  games = await import("../src/db/games.js");
});

const inHour = () => new Date(Date.now() + 3600e3).toISOString();

test("cria convite de jogo como mensagem com o cartão", async () => {
  const { admin, group } = await fixtures();
  const { message } = games.createGameInvite(group.id, admin.id, { game: "  Valorant ", startsAt: inHour(), slots: 5 });
  assert.equal(message.kind, "game");
  assert.equal(message.game.title, "Valorant");
  assert.equal(message.game.slots, 5);
  assert.deepEqual(message.game.yes, [admin.id], "quem convida já está dentro");
});

test("validações: jogo, horário e vagas", async () => {
  const { admin, member, group } = await fixtures();
  assert.ok(games.createGameInvite(group.id, admin.id, { game: "", startsAt: inHour() }).error);
  assert.ok(games.createGameInvite(group.id, admin.id, { game: "LoL", startsAt: new Date(Date.now() - 3600e3).toISOString() }).error);
  assert.ok(games.createGameInvite(group.id, admin.id, { game: "LoL", startsAt: inHour(), slots: 1 }).error);
  const outsider = (await fixtures()).admin;
  assert.equal(games.createGameInvite(group.id, outsider.id, { game: "LoL", startsAt: inHour() }), null);
  assert.ok(member);
});

test("responder troca a resposta e respeita as vagas", async () => {
  const { repo, admin, member, group } = await fixtures();
  const third = repo.createUser({ username: `g${Math.random().toString(36).slice(2, 7)}`, displayName: "Caio", password: "x12345" });
  db.prepare("INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").run(group.id, third.id, new Date().toISOString());
  const { message } = games.createGameInvite(group.id, admin.id, { game: "CS", startsAt: inHour(), slots: 2 });
  let result = games.answerGame(message.id, member.id, "maybe");
  assert.deepEqual(result.message.game.maybe, [member.id]);
  result = games.answerGame(message.id, member.id, "yes");
  assert.deepEqual(result.message.game.yes.sort(), [admin.id, member.id].sort());
  assert.deepEqual(result.message.game.maybe, []);
  assert.equal(games.answerGame(message.id, third.id, "yes").error, "Lotado: já tem 2 confirmados.");
  assert.deepEqual(games.answerGame(message.id, third.id, "no").message.game.no, [third.id]);
  assert.equal(games.answerGame(message.id, third.id, "talvez"), null, "resposta inválida");
});

test("na hora marcada devolve quem confirmou, só uma vez", async () => {
  const { admin, member, group } = await fixtures();
  const { message } = games.createGameInvite(group.id, admin.id, { game: "Minecraft", startsAt: inHour() });
  games.answerGame(message.id, member.id, "maybe");
  db.prepare("UPDATE game_invites SET starts_at = ? WHERE message_id = ?").run(new Date(Date.now() - 1000).toISOString(), message.id);
  const due = games.dueGames().find((item) => item.messageId === message.id);
  assert.ok(due);
  assert.deepEqual(due.notify.sort(), [admin.id, member.id].sort(), "confirmados e talvez");
  assert.equal(games.dueGames().find((item) => item.messageId === message.id), undefined);
});
