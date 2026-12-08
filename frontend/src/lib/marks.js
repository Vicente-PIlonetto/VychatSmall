// Marcas do editor de imagem (traço, texto, borrão). Coordenadas normalizadas
// (0–1) sobre a imagem já girada; tamanhos relativos ao maior lado, então
// não mudam quando a imagem gira.

const rotatePoint = ([x, y], step) => (step === 90 ? [1 - y, x] : [y, 1 - x]);

/** Gira uma marca junto com a imagem (step = 90 ou -90). */
export function rotateMark(mark, step) {
  if (mark.type === "blur") {
    const { x, y, w, h } = mark;
    return step === 90 ? { ...mark, x: 1 - y - h, y: x, w: h, h: w } : { ...mark, x: y, y: 1 - x - w, w: h, h: w };
  }
  if (mark.type === "stroke") return { ...mark, points: mark.points.map((point) => rotatePoint(point, step)) };
  const [x, y] = rotatePoint([mark.x, mark.y], step);
  return { ...mark, x, y };
}

/** Espelha na horizontal (da tela). */
export function flipMark(mark) {
  if (mark.type === "blur") return { ...mark, x: 1 - mark.x - mark.w };
  if (mark.type === "stroke") return { ...mark, points: mark.points.map(([x, y]) => [1 - x, y]) };
  return { ...mark, x: 1 - mark.x };
}

/** Retângulo a partir de dois cantos quaisquer, preso dentro da imagem. */
export function rectFromPoints([ax, ay], [bx, by]) {
  const clamp = (value) => Math.min(1, Math.max(0, value));
  const x1 = clamp(Math.min(ax, bx));
  const y1 = clamp(Math.min(ay, by));
  const x2 = clamp(Math.max(ax, bx));
  const y2 = clamp(Math.max(ay, by));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Tamanho do quadradinho do mosaico: grosso o bastante para não dar para ler. */
export function mosaicBlock(width, height) {
  return Math.max(6, Math.round(Math.max(width, height) / 60));
}

/** Desenha as marcas num canvas que já tem a imagem girada. */
export function paintMarks(ctx, marks, width, height) {
  const longSide = Math.max(width, height);
  for (const mark of marks) {
    if (mark.type === "blur") {
      const sx = Math.round(mark.x * width);
      const sy = Math.round(mark.y * height);
      const sw = Math.max(1, Math.round(mark.w * width));
      const sh = Math.max(1, Math.round(mark.h * height));
      const block = mosaicBlock(width, height);
      const tiny = ctx.canvas.ownerDocument.createElement("canvas");
      tiny.width = Math.max(1, Math.ceil(sw / block));
      tiny.height = Math.max(1, Math.ceil(sh / block));
      tiny.getContext("2d").drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, sx, sy, sw, sh);
      ctx.restore();
    } else if (mark.type === "stroke") {
      if (!mark.points.length) continue;
      ctx.save();
      ctx.strokeStyle = mark.color;
      ctx.fillStyle = mark.color;
      ctx.lineWidth = mark.size * longSide;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      const [first, ...rest] = mark.points;
      ctx.moveTo(first[0] * width, first[1] * height);
      if (!rest.length) {
        ctx.arc(first[0] * width, first[1] * height, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        for (const [x, y] of rest) ctx.lineTo(x * width, y * height);
        ctx.stroke();
      }
      ctx.restore();
    } else if (mark.type === "text" && mark.text) {
      ctx.save();
      const size = mark.size * longSide;
      ctx.font = `700 ${size}px "Onest Variable", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = mark.color === "#ffffff" || mark.color === "#ffd60a" ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)";
      ctx.strokeText(mark.text, mark.x * width, mark.y * height);
      ctx.fillStyle = mark.color;
      ctx.fillText(mark.text, mark.x * width, mark.y * height);
      ctx.restore();
    }
  }
}

/** Marca de texto sob o ponto (a mais recente primeiro), usando a caixa medida. */
export function hitText(marks, [px, py], measure) {
  for (let index = marks.length - 1; index >= 0; index -= 1) {
    const mark = marks[index];
    if (mark.type !== "text") continue;
    const { w, h } = measure(mark);
    if (Math.abs(px - mark.x) <= w / 2 && Math.abs(py - mark.y) <= h / 2) return index;
  }
  return -1;
}
