import { test } from "node:test";
import assert from "node:assert/strict";
import { nameColor, setCustomColors } from "../src/lib/format.js";

test("cor escolhida pela pessoa vence a cor automática", () => {
  const auto = nameColor("u_x");
  setCustomColors([{ id: "u_x", color: "#ff66aa" }, { id: "u_y", color: null }]);
  assert.equal(nameColor("u_x"), "#ff66aa");
  assert.equal(nameColor("u_y"), nameColor("u_y"), "sem cor: automática");
  setCustomColors([]);
  assert.equal(nameColor("u_x"), auto, "removida: volta à automática");
});
