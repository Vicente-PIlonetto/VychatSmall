import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setupTestEnv, fixtures } from "./helpers.js";

before(async () => { await setupTestEnv(); });

test("cor de perfil: aceita hex, normaliza e pode limpar", async () => {
  const { repo, admin } = await fixtures();
  assert.equal(repo.updateUser(admin.id, { color: "#FF66AA" }).color, "#ff66aa");
  assert.equal(repo.updateUser(admin.id, { displayName: "Ana S" }).color, "#ff66aa", "outra edição mantém a cor");
  assert.equal(repo.updateUser(admin.id, { color: null }).color, null);
});

test("cor inválida é recusada", async () => {
  const { repo, admin } = await fixtures();
  assert.throws(() => repo.updateUser(admin.id, { color: "red; background:url(x)" }), /Cor inválida/);
});

test("capa: salva e remove", async () => {
  const { repo, admin } = await fixtures();
  assert.equal(repo.updateUser(admin.id, { coverUrl: "/avatars/capa.jpg" }).coverUrl, "/avatars/capa.jpg");
  assert.equal(repo.updateUser(admin.id, { coverUrl: null }).coverUrl, null);
});
