import { test } from "node:test";
import assert from "node:assert/strict";
import { whenLabel } from "../src/lib/games.js";

const now = new Date(2026, 11, 7, 20, 0, 0).getTime(); // seg, 7/12 20:00 (hora local)
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();

test("rótulo do horário do convite", () => {
  assert.equal(whenLabel(at(7, 19, 50), now), "começou");
  assert.equal(whenLabel(at(7, 20, 0), now), "agora");
  assert.equal(whenLabel(at(7, 20, 25), now), "em 25 min");
  assert.equal(whenLabel(at(7, 22, 0), now), "hoje às 22:00");
  assert.equal(whenLabel(at(8, 21, 30), now), "amanhã às 21:30");
  assert.match(whenLabel(at(12, 15, 0), now), /^sáb\.?, 12\/12 às 15:00$/);
});
