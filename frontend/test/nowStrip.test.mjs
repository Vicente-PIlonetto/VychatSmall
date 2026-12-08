import { test } from "node:test";
import assert from "node:assert/strict";
import { nowStrip } from "../src/lib/nowStrip.js";

const now = Date.parse("2026-12-07T21:30:00Z");
const users = [
  { id: "me", displayName: "Eu" },
  { id: "a", displayName: "Ana" },
  { id: "b", displayName: "Bruno" },
  { id: "c", displayName: "Carla" },
  { id: "d", displayName: "Diego" },
  { id: "e", displayName: "Edu", status: "invisible" }
];

test("ordem: em chamada, jogando, online; sem mim e sem offline", () => {
  const rooms = { conv1: { participants: [{ user: { id: "c" } }, { user: { id: "me" } }] } };
  const games = [{ title: "Valorant", startsAt: "2026-12-07T21:00:00Z", yes: ["b", "me"] }];
  const strip = nowStrip({ users, meId: "me", online: new Set(["me", "a", "b", "c"]), rooms, games, now });
  assert.deepEqual(strip.map((item) => [item.user.id, item.kind]), [["c", "call"], ["b", "game"], ["a", "online"]]);
  assert.equal(strip[0].roomId, "conv1");
  assert.equal(strip[1].label, "Valorant");
});

test("jogo que ainda não começou ou acabou há mais de 3 h não conta", () => {
  const games = [
    { title: "LoL", startsAt: "2026-12-07T22:00:00Z", yes: ["a"] },
    { title: "CS", startsAt: "2026-12-07T18:00:00Z", yes: ["a"] }
  ];
  const strip = nowStrip({ users, meId: "me", online: new Set(["a"]), rooms: {}, games, now });
  assert.deepEqual(strip.map((item) => item.kind), ["online"]);
});

test("vazio quando ninguém está online", () => {
  assert.deepEqual(nowStrip({ users, meId: "me", online: new Set(["me"]), rooms: {}, games: [], now }), []);
});
