import { test } from "node:test";
import assert from "node:assert/strict";
import { createDraftStore } from "../src/lib/drafts.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("digitação vira um envio só, depois do atraso", async () => {
  const saved = [];
  const store = createDraftStore({ delay: 20, clientId: "a", save: (id, text, from) => saved.push([id, text, from]) });
  store.set("c1", "o");
  store.set("c1", "oi");
  store.set("c1", "oi!");
  assert.equal(store.get("c1"), "oi!");
  assert.equal(saved.length, 0);
  await wait(40);
  assert.deepEqual(saved, [["c1", "oi!", "a"]]);
});

test("enviar a mensagem apaga na hora", async () => {
  const saved = [];
  const store = createDraftStore({ delay: 1000, save: (id, text) => saved.push([id, text]) });
  store.set("c1", "rascunho");
  store.clear("c1");
  assert.equal(store.get("c1"), "");
  assert.deepEqual(saved, [["c1", ""]]);
});

test("aplica o que chega de outro aparelho e ignora o próprio eco", () => {
  const store = createDraftStore({ clientId: "eu" });
  const seen = [];
  store.subscribe((id, text, remote) => seen.push([id, text, remote]));
  assert.equal(store.applyRemote({ conversationId: "c1", text: "do celular", clientId: "outro" }), true);
  assert.equal(store.get("c1"), "do celular");
  assert.equal(store.applyRemote({ conversationId: "c1", text: "eco", clientId: "eu" }), false);
  assert.equal(store.get("c1"), "do celular");
  assert.deepEqual(seen, [["c1", "do celular", true]]);
});

test("digitação local ainda não enviada vence a remota", () => {
  const store = createDraftStore({ delay: 1000, clientId: "eu", save: () => {} });
  store.set("c1", "digitando aqui");
  assert.equal(store.applyRemote({ conversationId: "c1", text: "de lá", clientId: "outro" }), false);
  assert.equal(store.get("c1"), "digitando aqui");
});

test("carregar do servidor não apaga o que já foi digitado", () => {
  const store = createDraftStore({ delay: 1000, save: () => {} });
  store.set("c1", "local");
  store.load([{ conversationId: "c1", text: "servidor" }, { conversationId: "c2", text: "outro" }]);
  assert.equal(store.get("c1"), "local");
  assert.equal(store.get("c2"), "outro");
});
