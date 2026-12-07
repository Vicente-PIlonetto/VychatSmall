import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionCandidates, EVERYONE } from "../src/lib/mentions.js";

const people = [
  { id: "1", username: "joao", displayName: "João Silva" },
  { id: "2", username: "bia", displayName: "Beatriz" }
];

test("em grupo, @todos aparece primeiro com busca vazia", () => {
  const list = mentionCandidates(people, "", { group: true });
  assert.equal(list[0], EVERYONE);
  assert.equal(list.length, 3);
});

test("busca ignora acento e acha @todos por 'to'", () => {
  assert.deepEqual(mentionCandidates(people, "joa", { group: true }).map((item) => item.id), ["1"]);
  assert.deepEqual(mentionCandidates(people, "to", { group: true }).map((item) => item.id), [EVERYONE.id]);
});

test("conversa direta não oferece @todos", () => {
  assert.deepEqual(mentionCandidates(people, "", { group: false }).map((item) => item.id), ["1", "2"]);
});
