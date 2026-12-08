// Contas do recorte de imagem. O retângulo é normalizado (0–1) sobre a imagem
// já girada; `aspect` é largura/altura em pixels (null = livre).

export const MIN_SIZE = 0.05;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function rotatedSize(width, height, rotation) {
  return rotation % 180 === 0 ? { width, height } : { width: height, height: width };
}

/** Maior retângulo centralizado com a proporção pedida que cabe na imagem. */
export function fitAspect(aspect, width, height) {
  if (!aspect) return { x: 0, y: 0, w: 1, h: 1 };
  let w = 1;
  let h = (width / aspect) / height;
  if (h > 1) {
    h = 1;
    w = (height * aspect) / width;
  }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export function moveRect(rect, dx, dy) {
  return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.w), y: clamp(rect.y + dy, 0, 1 - rect.h) };
}

/**
 * Arrasta um canto (`nw`, `ne`, `sw`, `se`) mantendo o canto oposto parado.
 * Com proporção travada, a largura manda e a altura acompanha; se não couber, encolhe as duas.
 */
export function resizeRect(rect, corner, dx, dy, aspect, width, height) {
  const west = corner.includes("w");
  const north = corner.includes("n");
  const ax = west ? rect.x + rect.w : rect.x;
  const ay = north ? rect.y + rect.h : rect.y;
  const px = clamp((west ? rect.x : rect.x + rect.w) + dx, 0, 1);
  const py = clamp((north ? rect.y : rect.y + rect.h) + dy, 0, 1);
  const roomW = west ? ax : 1 - ax;
  const roomH = north ? ay : 1 - ay;
  let w = clamp(west ? ax - px : px - ax, MIN_SIZE, roomW);
  let h = clamp(north ? ay - py : py - ay, MIN_SIZE, roomH);
  if (aspect) {
    h = (w * width) / aspect / height;
    if (h > roomH) {
      h = roomH;
      w = (h * height * aspect) / width;
    }
    if (h < MIN_SIZE) {
      h = MIN_SIZE;
      w = (h * height * aspect) / width;
    }
  }
  return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}

/** Retângulo em pixels inteiros da imagem girada, para recortar no canvas. */
export function toPixels(rect, width, height) {
  const x = Math.round(rect.x * width);
  const y = Math.round(rect.y * height);
  return { x, y, w: Math.max(1, Math.min(width - x, Math.round(rect.w * width))), h: Math.max(1, Math.min(height - y, Math.round(rect.h * height))) };
}

export function isEditableImage(file) {
  return /^image\/(jpeg|png|webp|bmp)$/.test(file?.type || "");
}
