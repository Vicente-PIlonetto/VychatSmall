import React, { useEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { IconButton } from "./index.jsx";

const MIN = 1;
const MAX = 6;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Imagem com zoom: toque/clique alterna o zoom no ponto tocado, roda do mouse e
 * pinça ajustam, arrastar move a imagem ampliada.
 */
export default function ZoomImage({ src, alt, onBackdrop }) {
  const imgRef = useRef(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [smooth, setSmooth] = useState(false);
  const [dragging, setDragging] = useState(false);
  const viewRef = useRef(view);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  viewRef.current = view;

  useEffect(() => setView({ s: 1, x: 0, y: 0 }), [src]);

  // Mantém a imagem cobrindo a própria área (sem "sumir" para fora).
  function bounded(next) {
    const img = imgRef.current;
    if (!img || next.s <= 1) return { s: 1, x: 0, y: 0 };
    const w = img.offsetWidth;
    const h = img.offsetHeight;
    return { s: next.s, x: clamp(next.x, w * (1 - next.s), 0), y: clamp(next.y, h * (1 - next.s), 0) };
  }

  function zoomAt(clientX, clientY, nextScale, animate = false) {
    const img = imgRef.current;
    if (!img) return;
    const current = viewRef.current;
    const rect = img.getBoundingClientRect();
    const baseLeft = rect.left - current.x;
    const baseTop = rect.top - current.y;
    const s2 = clamp(nextScale, MIN, MAX);
    const u = (clientX - rect.left) / current.s;
    const v = (clientY - rect.top) / current.s;
    setSmooth(animate);
    setView(bounded({ s: s2, x: clientX - baseLeft - u * s2, y: clientY - baseTop - v * s2 }));
  }

  function zoomCenter(factor) {
    const rect = imgRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, viewRef.current.s * factor, true);
  }

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "+" || event.key === "=") zoomCenter(1.5);
      if (event.key === "-") zoomCenter(1 / 1.5);
      if (event.key === "0") {
        setSmooth(true);
        setView({ s: 1, x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onWheel(event) {
    event.preventDefault();
    zoomAt(event.clientX, event.clientY, viewRef.current.s * Math.exp(-event.deltaY * 0.0022));
  }

  // A roda precisa de listener não-passivo para impedir a rolagem da página.
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return undefined;
    img.addEventListener("wheel", onWheel, { passive: false });
    return () => img.removeEventListener("wheel", onWheel);
  });

  function onPointerDown(event) {
    event.preventDefault();
    imgRef.current.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = viewRef.current;
    const rect = imgRef.current.getBoundingClientRect();
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        type: "pinch",
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        start: current,
        baseLeft: rect.left - current.x,
        baseTop: rect.top - current.y,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      };
    } else {
      gesture.current = { type: "pan", startX: event.clientX, startY: event.clientY, start: current, moved: false };
    }
  }

  function onPointerMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (!g) return;
    setSmooth(false);
    if (g.type === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s2 = clamp(g.start.s * (dist / g.dist), MIN, MAX);
      const u = (g.mid.x - g.baseLeft - g.start.x) / g.start.s;
      const v = (g.mid.y - g.baseTop - g.start.y) / g.start.s;
      setView(bounded({ s: s2, x: mid.x - g.baseLeft - u * s2, y: mid.y - g.baseTop - v * s2 }));
      return;
    }
    if (g.type === "pan") {
      const dx = event.clientX - g.startX;
      const dy = event.clientY - g.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
      if (g.start.s > 1 && g.moved) {
        setDragging(true);
        setView(bounded({ s: g.start.s, x: g.start.x + dx, y: g.start.y + dy }));
      }
    }
  }

  function onPointerUp(event) {
    const g = gesture.current;
    pointers.current.delete(event.pointerId);
    setDragging(false);
    if (g?.type === "pan" && !g.moved && pointers.current.size === 0) {
      // Toque simples: amplia no ponto tocado ou volta ao tamanho normal.
      if (viewRef.current.s > 1) {
        setSmooth(true);
        setView({ s: 1, x: 0, y: 0 });
      } else {
        zoomAt(event.clientX, event.clientY, 2.5, true);
      }
    }
    if (pointers.current.size === 0) gesture.current = null;
    else if (pointers.current.size === 1) {
      const [rest] = [...pointers.current.values()];
      gesture.current = { type: "pan", startX: rest.x, startY: rest.y, start: viewRef.current, moved: true };
    }
  }

  return (
    <>
      <div
        className={`zoom-surface ${view.s > 1 ? "zoomed" : ""} ${dragging ? "dragging" : ""} ${smooth ? "smooth" : ""}`}
        onMouseDown={(event) => event.target === event.currentTarget && onBackdrop?.()}
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      <div className="zoom-controls">
        <IconButton label="Diminuir zoom" onClick={() => zoomCenter(1 / 1.5)} disabled={view.s <= 1}><Minus size={18} /></IconButton>
        <span>{Math.round(view.s * 100)}%</span>
        <IconButton label="Aumentar zoom" onClick={() => zoomCenter(1.5)} disabled={view.s >= MAX}><Plus size={18} /></IconButton>
        <IconButton label="Tamanho original" onClick={() => { setSmooth(true); setView({ s: 1, x: 0, y: 0 }); }} disabled={view.s === 1}><Maximize size={16} /></IconButton>
      </div>
    </>
  );
}
