import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { initials } from "../lib/format.js";

const SHADES = [100, 82, 66, 52];

export function Avatar({ src, name, size = 44, online = false, className = "", tint }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  // Ladrilhos em tons da cor de destaque, variando pela pessoa/grupo.
  let hash = 0;
  for (const char of tint || name || "") hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const shade = SHADES[Math.abs(hash) % SHADES.length];
  return (
    <span className={`avatar ${className}`} style={{ "--size": `${size}px`, "--tile": `color-mix(in srgb, var(--accent) ${shade}%, #000)` }}>
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <span className="avatar-initials">{initials(name)}</span>}
      {online && <i className={`avatar-online ${typeof online === "string" ? `p-${online}` : ""}`} aria-label={typeof online === "string" ? online : "online"} />}
    </span>
  );
}

export function IconButton({ label, children, className = "", ...props }) {
  return (
    <button type="button" className={`icon-btn ${className}`} title={label} aria-label={label} {...props}>
      {children}
    </button>
  );
}

/** Painel que desliza sobre a lista (esquerda) ou ao lado da conversa (direita). */
export function Drawer({ side = "left", title, onClose, children, className = "" }) {
  return (
    <section className={`drawer drawer-${side} ${className}`} role="dialog" aria-label={title}>
      <header className="drawer-header">
        <IconButton label="Voltar" onClick={onClose}>{side === "left" ? <ArrowLeft size={20} /> : <X size={20} />}</IconButton>
        <h2>{title}</h2>
      </header>
      <div className="drawer-body">{children}</div>
    </section>
  );
}

export function Dialog({ title, children, actions, onClose, className = "" }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div className={`dialog ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        {title && <h3>{title}</h3>}
        {children}
        {actions && <footer className="dialog-actions">{actions}</footer>}
      </div>
    </div>
  );
}

/** Menu flutuante posicionado no ponto clicado, sempre dentro da tela. */
export function PopMenu({ x, y, onClose, children, className = "" }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y, origin: "top left" });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetWidth/Height ignoram a transformação da animação de abertura.
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const flipX = x + width > window.innerWidth - 8;
    const flipY = y + height > window.innerHeight - 8;
    setPos({
      left: Math.max(8, flipX ? x - width : x),
      top: Math.max(8, Math.min(flipY ? y - height : y, window.innerHeight - height - 8)),
      origin: `${flipY ? "bottom" : "top"} ${flipX ? "right" : "left"}`
    });
  }, [x, y]);

  useEffect(() => {
    const close = (event) => {
      if (ref.current?.contains(event.target)) return;
      onClose();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const onScroll = (event) => {
      if (ref.current?.contains(event.target)) return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={`pop-menu ${className}`} style={{ left: pos.left, top: pos.top, transformOrigin: pos.origin }} role="menu">
      {children}
    </div>
  );
}

export function MenuItem({ icon, children, danger, ...props }) {
  return (
    <button type="button" role="menuitem" className={`menu-item ${danger ? "danger" : ""}`} {...props}>
      {icon}
      <span>{children}</span>
    </button>
  );
}

export function Toasts({ items }) {
  return (
    <div className="toasts" aria-live="polite">
      {items.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone || ""}`}>{toast.text}</div>
      ))}
    </div>
  );
}

export function useToasts() {
  const [items, setItems] = useState([]);
  function push(text, tone = "") {
    const id = Math.random().toString(36).slice(2);
    setItems((current) => [...current, { id, text, tone }]);
    setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 3200);
  }
  return [items, push];
}

export function Spinner({ size = 18 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="Carregando" />;
}
