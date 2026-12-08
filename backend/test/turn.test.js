import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { iceServersFor } from "../src/turn.js";

test("sem TURN configurado devolve só STUN", () => {
  const servers = iceServersFor("u1", { secret: "", urls: [] });
  assert.equal(servers.length, 1);
  assert.ok(servers[0].urls.some((url) => url.startsWith("stun:")));
});

test("gera credencial temporária no formato do coturn (use-auth-secret)", () => {
  const now = 1_800_000_000_000;
  const servers = iceServersFor("user-42", { secret: "s3gredo", urls: ["turns:turn.example:8443?transport=tcp"], ttlSeconds: 3600, now });
  const turn = servers.find((server) => server.username);
  assert.deepEqual(turn.urls, ["turns:turn.example:8443?transport=tcp"]);
  assert.equal(turn.username, `${1_800_000_000 + 3600}:user-42`);
  const expected = crypto.createHmac("sha1", "s3gredo").update(turn.username).digest("base64");
  assert.equal(turn.credential, expected);
});
