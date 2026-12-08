import { test } from "node:test";
import assert from "node:assert/strict";
import { flipMark, hitText, mosaicBlock, rectFromPoints, rotateMark } from "../src/lib/marks.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
const near = (a, b) => {
  if (typeof a === "number") return close(a, b);
  if (Array.isArray(a)) return a.forEach((item, index) => near(item, b[index]));
  if (a && typeof a === "object") {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
    for (const key of Object.keys(a)) near(a[key], b[key]);
    return;
  }
  assert.equal(a, b);
};

test("girar 4 vezes volta ao lugar", () => {
  const marks = [
    { type: "blur", x: 0.1, y: 0.2, w: 0.3, h: 0.1 },
    { type: "stroke", points: [[0.1, 0.9], [0.5, 0.5]] },
    { type: "text", x: 0.2, y: 0.7, text: "oi" }
  ];
  for (const step of [90, -90]) {
    for (const mark of marks) {
      let turned = mark;
      for (let i = 0; i < 4; i += 1) turned = rotateMark(turned, step);
      near(turned, mark);
    }
  }
});

test("girar para a direita leva o canto de cima à esquerda para cima à direita", () => {
  const blur = rotateMark({ type: "blur", x: 0, y: 0, w: 0.2, h: 0.1 }, 90);
  close(blur.x + blur.w, 1);
  close(blur.y, 0);
  close(blur.w, 0.1);
  close(blur.h, 0.2);
  const text = rotateMark({ type: "text", x: 0.1, y: 0.1 }, 90);
  close(text.x, 0.9);
  close(text.y, 0.1);
});

test("espelhar é horizontal e se desfaz sozinho", () => {
  const blur = { type: "blur", x: 0.1, y: 0.2, w: 0.3, h: 0.1 };
  close(flipMark(blur).x, 0.6);
  near(flipMark(flipMark(blur)), blur);
  near(flipMark({ type: "stroke", points: [[0.25, 0.5]] }).points, [[0.75, 0.5]]);
});

test("retângulo de dois cantos em qualquer ordem e preso na imagem", () => {
  near(rectFromPoints([0.6, 0.8], [0.2, 0.3]), { x: 0.2, y: 0.3, w: 0.4, h: 0.5 });
  const out = rectFromPoints([-0.5, 0.5], [0.5, 1.5]);
  assert.equal(out.x, 0);
  assert.equal(out.y + out.h, 1);
});

test("mosaico grosso em foto grande, mínimo em foto pequena", () => {
  assert.equal(mosaicBlock(4000, 3000), 67);
  assert.equal(mosaicBlock(100, 100), 6);
});

test("acha o texto clicado, o de cima primeiro", () => {
  const marks = [
    { type: "text", x: 0.5, y: 0.5, text: "a" },
    { type: "stroke", points: [] },
    { type: "text", x: 0.52, y: 0.5, text: "b" }
  ];
  const measure = () => ({ w: 0.1, h: 0.05 });
  assert.equal(hitText(marks, [0.5, 0.5], measure), 2);
  assert.equal(hitText(marks, [0.46, 0.5], measure), 0);
  assert.equal(hitText(marks, [0.9, 0.9], measure), -1);
});
