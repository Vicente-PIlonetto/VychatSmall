import { test } from "node:test";
import assert from "node:assert/strict";
import { fitAspect, isEditableImage, MIN_SIZE, moveRect, resizeRect, rotatedSize, toPixels } from "../src/lib/crop.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("girar 90° troca largura e altura", () => {
  assert.deepEqual(rotatedSize(800, 600, 90), { width: 600, height: 800 });
  assert.deepEqual(rotatedSize(800, 600, 180), { width: 800, height: 600 });
});

test("fitAspect cabe na imagem e fica centralizado", () => {
  const square = fitAspect(1, 800, 400);
  close(square.w * 800, square.h * 400);
  close(square.h, 1);
  close(square.x, 0.25);
  const wide = fitAspect(16 / 9, 400, 800);
  close(wide.w, 1);
  close((wide.w * 400) / (wide.h * 800), 16 / 9);
  assert.deepEqual(fitAspect(null, 10, 10), { x: 0, y: 0, w: 1, h: 1 });
});

test("mover não deixa sair da imagem", () => {
  assert.deepEqual(moveRect({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, -0.9), { x: 0.6, y: 0, w: 0.4, h: 0.4 });
});

test("redimensionar livre mantém o canto oposto parado", () => {
  const next = resizeRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "nw", -0.1, 0.1, null, 100, 100);
  close(next.x + next.w, 0.7);
  close(next.y + next.h, 0.7);
  close(next.x, 0.1);
  close(next.y, 0.3);
});

test("redimensionar não passa da borda nem fica menor que o mínimo", () => {
  const big = resizeRect({ x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, "se", 2, 2, null, 100, 100);
  close(big.x + big.w, 1);
  close(big.y + big.h, 1);
  const tiny = resizeRect({ x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, "se", -1, -1, null, 100, 100);
  close(tiny.w, MIN_SIZE);
  close(tiny.h, MIN_SIZE);
});

test("com proporção travada a área segue a proporção e cabe na imagem", () => {
  const next = resizeRect({ x: 0.1, y: 0.6, w: 0.2, h: 0.2 }, "se", 0.8, 0, 1, 200, 100);
  close((next.w * 200) / (next.h * 100), 1);
  assert.ok(next.y + next.h <= 1 + 1e-9);
  assert.ok(next.x + next.w <= 1 + 1e-9);
});

test("toPixels arredonda sem passar da imagem", () => {
  assert.deepEqual(toPixels({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, 101, 99), { x: 51, y: 50, w: 50, h: 49 });
});

test("só edita imagens estáticas", () => {
  assert.equal(isEditableImage({ type: "image/jpeg" }), true);
  assert.equal(isEditableImage({ type: "image/gif" }), false);
  assert.equal(isEditableImage({ type: "video/mp4" }), false);
});
