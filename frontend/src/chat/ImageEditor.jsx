import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Crop, EyeOff, FlipHorizontal2, Pencil, RotateCcw, RotateCw, RefreshCcw, Type, Undo2, X } from "lucide-react";
import { fitAspect, moveRect, resizeRect, rotatedSize, toPixels } from "../lib/crop.js";
import { flipMark, hitText, paintMarks, rectFromPoints, rotateMark } from "../lib/marks.js";
import { Spinner } from "../ui/index.jsx";

const ASPECTS = [
  ["free", "Livre", null],
  ["square", "1:1", 1],
  ["portrait", "4:5", 4 / 5],
  ["wide", "16:9", 16 / 9]
];
const MODES = [
  ["crop", "Cortar", Crop],
  ["draw", "Desenhar", Pencil],
  ["text", "Texto", Type],
  ["blur", "Borrar", EyeOff]
];
const COLORS = ["#ffffff", "#111111", "#ff3b30", "#ffd60a", "#34c759", "#0a84ff", "#ff2d92"];
const BRUSH = { s: 0.006, m: 0.012, l: 0.024 };
const TEXT = { s: 0.04, m: 0.065, l: 0.1 };
const PREVIEW_MAX = 1400;
const CORNERS = ["nw", "ne", "sw", "se"];
const FULL = { x: 0, y: 0, w: 1, h: 1 };

/** Desenha a imagem girada/espelhada num canvas do tamanho pedido. */
function drawTransformed(image, rotation, flip, scale) {
  const { width, height } = rotatedSize(image.naturalWidth, image.naturalHeight, rotation);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (flip) ctx.scale(-1, 1);
  ctx.rotate((rotation * Math.PI) / 180);
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  ctx.drawImage(image, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0); // as marcas são desenhadas depois, sem a rotação
  return canvas;
}

function outputType(type) {
  return type === "image/png" || type === "image/webp" ? type : "image/jpeg";
}

export default function ImageEditor({ file, onCancel, onSave }) {
  const [image, setImage] = useState(null);
  const [rotation, setRotation] = useState(0);
  const [flip, setFlip] = useState(false);
  const [aspect, setAspect] = useState("free");
  const [rect, setRect] = useState(FULL);
  const [marks, setMarks] = useState([]);
  const [live, setLive] = useState(null);
  const [mode, setMode] = useState("crop");
  const [color, setColor] = useState(COLORS[2]);
  const [size, setSize] = useState("m");
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const holderRef = useRef(null);
  const canvasRef = useRef(null);
  const baseRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const onKey = (event) => {
      if (draft) return; // o campo de texto cuida das próprias teclas
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        onCancel();
      } else if (event.key === "Enter") {
        event.stopPropagation();
        event.preventDefault();
        save();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const size2d = image ? rotatedSize(image.naturalWidth, image.naturalHeight, rotation) : null;
  const ratio = ASPECTS.find(([id]) => id === aspect)[2];

  // Base da prévia: a imagem transformada, reduzida para caber na tela sem pesar.
  useLayoutEffect(() => {
    if (!image) return;
    const scale = Math.min(1, PREVIEW_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    baseRef.current = drawTransformed(image, rotation, flip, scale);
  }, [image, rotation, flip]);

  // Prévia = base + marcas (+ a marca sendo feita agora).
  useLayoutEffect(() => {
    const base = baseRef.current;
    const target = canvasRef.current;
    if (!base || !target) return;
    if (target.width !== base.width || target.height !== base.height) {
      target.width = base.width;
      target.height = base.height;
    }
    const ctx = target.getContext("2d");
    ctx.drawImage(base, 0, 0);
    paintMarks(ctx, live ? [...marks, live] : marks, target.width, target.height);
  }, [image, rotation, flip, marks, live]);

  function pickAspect(id) {
    setAspect(id);
    if (size2d) setRect(fitAspect(ASPECTS.find(([key]) => key === id)[2], size2d.width, size2d.height));
  }

  function rotate(step) {
    const next = (rotation + step + 360) % 360;
    setRotation(next);
    setMarks((current) => current.map((mark) => rotateMark(mark, step)));
    if (image) {
      const turned = rotatedSize(image.naturalWidth, image.naturalHeight, next);
      setRect(fitAspect(ratio, turned.width, turned.height));
    }
  }

  function toggleFlip() {
    setFlip((value) => !value);
    setMarks((current) => current.map(flipMark));
    setRect((current) => ({ ...current, x: 1 - current.x - current.w }));
  }

  function undo() {
    if (draft) return setDraft(null);
    setMarks((current) => current.slice(0, -1));
  }

  function reset() {
    setRotation(0);
    setFlip(false);
    setAspect("free");
    setRect(FULL);
    setMarks([]);
    setDraft(null);
  }

  function pointFrom(event) {
    const box = holderRef.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (event.clientY - box.top) / box.height))];
  }

  // ── Corte ──
  function startCrop(event, kind) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = holderRef.current.getBoundingClientRect();
    dragRef.current = { kind, startX: event.clientX, startY: event.clientY, start: rect, box };
  }

  function moveCrop(event) {
    const drag = dragRef.current;
    if (!drag || !size2d) return;
    const dx = (event.clientX - drag.startX) / drag.box.width;
    const dy = (event.clientY - drag.startY) / drag.box.height;
    setRect(drag.kind === "move" ? moveRect(drag.start, dx, dy) : resizeRect(drag.start, drag.kind, dx, dy, ratio, size2d.width, size2d.height));
  }

  // ── Desenho, texto e borrão ──
  function measure(mark) {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const px = mark.size * Math.max(canvas.width, canvas.height);
    ctx.save();
    ctx.font = `700 ${px}px "Onest Variable", system-ui, sans-serif`;
    const width = ctx.measureText(mark.text).width;
    ctx.restore();
    return { w: (width + px * 0.4) / canvas.width, h: (px * 1.3) / canvas.height };
  }

  function startMark(event) {
    if (event.button > 0) return;
    event.preventDefault();
    const point = pointFrom(event);
    if (mode === "text") {
      if (draft) commitDraft();
      const index = hitText(marks, point, measure);
      if (index >= 0) {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { kind: "text", index, start: point, origin: [marks[index].x, marks[index].y], moved: false };
      } else {
        setDraft({ x: point[0], y: point[1], value: "" });
      }
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (mode === "draw") {
      dragRef.current = { kind: "draw" };
      setLive({ type: "stroke", color, size: BRUSH[size], points: [point] });
    } else if (mode === "blur") {
      dragRef.current = { kind: "blur", start: point };
      setLive({ type: "blur", ...rectFromPoints(point, point) });
    }
  }

  function moveMark(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointFrom(event);
    if (drag.kind === "draw") {
      setLive((current) => {
        if (!current) return current;
        const last = current.points[current.points.length - 1];
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.002) return current;
        return { ...current, points: [...current.points, point] };
      });
    } else if (drag.kind === "blur") {
      setLive({ type: "blur", ...rectFromPoints(drag.start, point) });
    } else if (drag.kind === "text") {
      drag.moved = true;
      const x = Math.min(1, Math.max(0, drag.origin[0] + point[0] - drag.start[0]));
      const y = Math.min(1, Math.max(0, drag.origin[1] + point[1] - drag.start[1]));
      setMarks((current) => current.map((mark, index) => (index === drag.index ? { ...mark, x, y } : mark)));
    }
  }

  function endMark() {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.kind === "text" && !drag.moved) {
      // Tocou num texto sem arrastar: volta a editar.
      const mark = marks[drag.index];
      setMarks((current) => current.filter((_, index) => index !== drag.index));
      setColor(mark.color);
      setDraft({ x: mark.x, y: mark.y, value: mark.text, size: mark.size });
      return;
    }
    if (live && (live.type === "stroke" || (live.w > 0.01 && live.h > 0.01))) setMarks((current) => [...current, live]);
    setLive(null);
  }

  function commitDraft() {
    if (!draft) return;
    const text = draft.value.trim();
    if (text) setMarks((current) => [...current, { type: "text", x: draft.x, y: draft.y, text, color, size: draft.size || TEXT[size] }]);
    setDraft(null);
  }

  async function save() {
    if (!image || saving) return;
    if (draft) commitDraft();
    const finalMarks = draft?.value.trim() ? [...marks, { type: "text", x: draft.x, y: draft.y, text: draft.value.trim(), color, size: draft.size || TEXT[size] }] : marks;
    const untouched = rotation === 0 && !flip && !finalMarks.length && rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1;
    if (untouched) return onCancel();
    setSaving(true);
    const full = drawTransformed(image, rotation, flip, 1);
    paintMarks(full.getContext("2d"), finalMarks, full.width, full.height);
    const area = toPixels(rect, full.width, full.height);
    const out = document.createElement("canvas");
    out.width = area.w;
    out.height = area.h;
    out.getContext("2d").drawImage(full, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
    const type = outputType(file.type);
    out.toBlob((blob) => {
      setSaving(false);
      if (!blob) return onCancel();
      const name = type === file.type ? file.name : file.name.replace(/\.[^.]+$/, "") + ".jpg";
      onSave(new File([blob], name, { type, lastModified: Date.now() }));
    }, type, 0.92);
  }

  const cropStyle = { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` };
  const draftPx = draft && canvasRef.current ? (draft.size || TEXT[size]) * Math.max(canvasRef.current.width, canvasRef.current.height) * (canvasRef.current.getBoundingClientRect().width / canvasRef.current.width) : 0;

  return createPortal(
    <div className="image-editor" role="dialog" aria-modal="true" aria-label="Editar imagem">
      <header className="image-editor-top">
        <button className="icon-btn" onClick={onCancel} aria-label="Cancelar" title="Cancelar (Esc)"><X size={20} /></button>
        <nav className="editor-modes" aria-label="Ferramenta">
          {MODES.map(([id, label, Icon]) => (
            <button key={id} className={mode === id ? "on" : ""} aria-pressed={mode === id} onClick={() => { commitDraft(); setMode(id); }}>
              <Icon size={17} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="btn primary" onClick={save} disabled={!image || saving}>
          {saving ? <Spinner /> : <Check size={17} />} Pronto
        </button>
      </header>

      <div className="image-editor-stage">
        {!image ? <Spinner size={28} /> : (
          <div className={`crop-holder mode-${mode}`} ref={holderRef}>
            <canvas ref={canvasRef} className="crop-canvas" />
            {mode === "crop" ? (
              <div className="crop-box" style={cropStyle} onPointerDown={(event) => startCrop(event, "move")} onPointerMove={moveCrop} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}>
                {CORNERS.map((corner) => (
                  <span key={corner} className={`crop-handle ${corner}`} onPointerDown={(event) => startCrop(event, corner)} onPointerMove={moveCrop} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} />
                ))}
              </div>
            ) : (
              <>
                {(rect.w < 1 || rect.h < 1) && <div className="crop-box passive" style={cropStyle} />}
                <div className="mark-layer" onPointerDown={startMark} onPointerMove={moveMark} onPointerUp={endMark} onPointerCancel={endMark} />
              </>
            )}
            {draft && (
              <input
                className="text-draft"
                autoFocus
                value={draft.value}
                placeholder="Escreva…"
                maxLength={80}
                style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, color, fontSize: `${draftPx}px` }}
                onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                onBlur={commitDraft}
                onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") { event.preventDefault(); commitDraft(); }
                  if (event.key === "Escape") { event.preventDefault(); setDraft(null); }
                }}
              />
            )}
          </div>
        )}
      </div>

      <footer className="image-editor-tools">
        {mode === "crop" && (
          <>
            <div className="crop-aspects" role="radiogroup" aria-label="Proporção">
              {ASPECTS.map(([id, label]) => (
                <button key={id} role="radio" aria-checked={aspect === id} className={aspect === id ? "on" : ""} onClick={() => pickAspect(id)}>{label}</button>
              ))}
            </div>
            <div className="crop-actions">
              <button className="icon-btn" onClick={() => rotate(-90)} title="Girar para a esquerda" aria-label="Girar para a esquerda"><RotateCcw size={19} /></button>
              <button className="icon-btn" onClick={() => rotate(90)} title="Girar para a direita" aria-label="Girar para a direita"><RotateCw size={19} /></button>
              <button className={`icon-btn ${flip ? "on" : ""}`} onClick={toggleFlip} title="Espelhar" aria-label="Espelhar"><FlipHorizontal2 size={19} /></button>
            </div>
          </>
        )}
        {(mode === "draw" || mode === "text") && (
          <>
            <div className="editor-colors" role="radiogroup" aria-label="Cor">
              {COLORS.map((value) => (
                <button key={value} role="radio" aria-checked={color === value} aria-label={value} className={color === value ? "on" : ""} style={{ "--c": value }} onClick={() => setColor(value)} />
              ))}
            </div>
            <div className="crop-aspects" role="radiogroup" aria-label="Tamanho">
              {[["s", "P"], ["m", "M"], ["l", "G"]].map(([id, label]) => (
                <button key={id} role="radio" aria-checked={size === id} className={size === id ? "on" : ""} onClick={() => { setSize(id); if (draft) setDraft({ ...draft, size: TEXT[id] }); }}>{label}</button>
              ))}
            </div>
          </>
        )}
        {mode === "blur" && <span className="editor-hint">Arraste por cima do que quer esconder: nome, número, rosto.</span>}
        {mode === "text" && !draft && <span className="editor-hint">Toque na foto para escrever. Arraste um texto para mover.</span>}
        <div className="crop-actions">
          <button className="icon-btn" onClick={undo} disabled={!marks.length && !draft} title="Desfazer (Ctrl+Z)" aria-label="Desfazer"><Undo2 size={19} /></button>
          <button className="icon-btn" onClick={reset} title="Voltar ao original" aria-label="Voltar ao original"><RefreshCcw size={18} /></button>
        </div>
      </footer>
    </div>,
    document.body
  );
}
