import { test } from "node:test";
import assert from "node:assert/strict";
import { laterLabel, laterPresets, toLocalInput } from "../src/lib/later.js";

const ids = (now) => laterPresets(now).map((preset) => preset.id);

test("de tarde numa terça: hoje à noite e fim de semana", () => {
  const now = new Date(2026, 11, 8, 14, 30); // terça
  assert.deepEqual(ids(now), ["1h", "3h", "tonight", "tomorrow", "weekend"]);
  const byId = Object.fromEntries(laterPresets(now).map((preset) => [preset.id, preset.at]));
  assert.equal(byId.tonight.getHours(), 20);
  assert.equal(byId.tomorrow.getDate(), 9);
  assert.equal(byId.tomorrow.getHours(), 9);
  assert.equal(byId.weekend.getDay(), 6, "sábado");
  assert.equal(byId.weekend.getDate(), 12);
});

test("de noite numa sexta: sem 'hoje à noite', com segunda cedo", () => {
  const now = new Date(2026, 11, 11, 21, 0); // sexta
  assert.deepEqual(ids(now), ["1h", "3h", "tomorrow", "monday"]);
  const monday = laterPresets(now).find((preset) => preset.id === "monday").at;
  assert.equal(monday.getDay(), 1);
  assert.equal(monday.getDate(), 14);
  assert.equal(laterPresets(new Date(2026, 11, 12, 10)).find((preset) => preset.id === "monday").at.getDate(), 14, "sábado também");
});

test("domingo não repete a segunda; segunda aponta para o fim de semana", () => {
  const sunday = laterPresets(new Date(2026, 11, 13, 10));
  assert.equal(sunday.find((preset) => preset.id === "tomorrow").at.getDate(), 14);
  assert.equal(sunday.some((preset) => preset.id === "monday"), false, "sem repetir amanhã cedo");
  const monday = laterPresets(new Date(2026, 11, 14, 10));
  assert.equal(monday.find((preset) => preset.id === "weekend").at.getDate(), 19);
  assert.equal(monday.some((preset) => preset.id === "monday"), false);
});

test("todos os atalhos ficam no futuro", () => {
  for (let hour = 0; hour < 24; hour += 1) {
    const now = new Date(2026, 11, 8, hour, 59);
    laterPresets(now).forEach((preset) => assert.ok(preset.at > now, `${preset.id} às ${hour}h`));
  }
});

test("rótulo da hora do lembrete", () => {
  const now = new Date(2026, 11, 8, 14, 0);
  assert.equal(laterLabel(new Date(2026, 11, 8, 20, 0), now), "hoje às 20:00");
  assert.equal(laterLabel(new Date(2026, 11, 9, 9, 5), now), "amanhã às 09:05");
  assert.equal(laterLabel(new Date(2026, 11, 12, 10, 0), now), "sáb às 10:00");
  assert.equal(laterLabel(new Date(2026, 11, 25, 9, 0), now), "25/12 às 09:00");
  assert.equal(laterLabel(new Date(2026, 11, 7, 9, 0), now), "ontem às 09:00");
});

test("valor do campo de data no fuso local", () => {
  assert.equal(toLocalInput(new Date(2026, 0, 5, 7, 3)), "2026-01-05T07:03");
});
