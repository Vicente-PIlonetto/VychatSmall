import { test } from "node:test";
import assert from "node:assert/strict";
import { initials, nameColor, NAME_COLORS } from "../src/lib/format.js";

test("initials não corta emoji ao meio", () => {
  assert.equal(initials("Amigos 🎮"), "A🎮");
  assert.equal(initials("🔥 Time"), "🔥T");
  assert.equal(initials("ana souza"), "AS");
  assert.equal(initials(""), "?");
  assert.equal(initials("👨‍👩‍👧 Família"), "👨‍👩‍👧F");
});

test("paleta de nomes não tem vermelho nem laranja", () => {
  for (const hex of NAME_COLORS) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let hue = 0;
    if (max !== min) {
      if (max === r) hue = ((g - b) / (max - min)) * 60;
      else if (max === g) hue = (2 + (b - r) / (max - min)) * 60;
      else hue = (4 + (r - g) / (max - min)) * 60;
    }
    hue = (hue + 360) % 360;
    assert.ok(!(hue < 40 || hue > 345), `${hex} parece vermelho/laranja (matiz ${Math.round(hue)})`);
  }
  assert.ok(NAME_COLORS.includes(nameColor("qualquer-id")));
});
