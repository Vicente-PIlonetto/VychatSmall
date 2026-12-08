import React, { createContext, useContext, useMemo, useState } from "react";
import { AlarmClock, X } from "lucide-react";
import { laterLabel, laterPresets, toLocalInput } from "../lib/later.js";
import { Dialog } from "../ui/index.jsx";

/** Lembretes "pra depois" da pessoa: { items, byMessage, set, cancel }. */
export const LaterContext = createContext({ items: [], byMessage: new Map(), set: async () => {}, cancel: async () => {} });
export const useLater = () => useContext(LaterContext);

export function useLaterValue(items, set, cancel) {
  return useMemo(() => ({
    items,
    byMessage: new Map(items.filter((item) => !item.firedAt).map((item) => [item.messageId, item])),
    set,
    cancel
  }), [items, set, cancel]);
}

function previewOf(message) {
  if (message.kind === "sticker") return "Figurinha";
  if (message.content) return message.content;
  return { image: "Foto", video: "Vídeo", audio: "Mensagem de voz" }[message.attachments?.[0]?.kind] || message.attachments?.[0]?.originalName || "Mensagem";
}

export function LaterDialog({ message, meId, onClose, toast }) {
  const { set, byMessage } = useLater();
  const current = byMessage.get(message.id);
  const presets = useMemo(() => laterPresets(new Date()), []);
  const [custom, setCustom] = useState(() => toLocalInput(new Date(Date.now() + 2 * 3600e3)));
  const [busy, setBusy] = useState(false);

  async function pick(date) {
    if (busy) return;
    setBusy(true);
    try {
      await set(message.id, date.toISOString());
      toast(`Vou te lembrar ${laterLabel(date)}.`);
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Pra depois" onClose={onClose} className="later-dialog">
      <p className="later-quote">
        <strong>{message.senderId === meId ? "Você" : message.senderName?.split(" ")[0]}</strong>
        <span className="ellipsis">{previewOf(message)}</span>
      </p>
      {current && <p className="later-current"><AlarmClock size={15} /> Já marcada para {laterLabel(current.remindAt)}. Escolher outro horário troca.</p>}
      <div className="later-presets">
        {presets.map((preset) => (
          <button key={preset.id} onClick={() => pick(preset.at)} disabled={busy}>
            <strong>{preset.label}</strong>
            <small>{laterLabel(preset.at)}</small>
          </button>
        ))}
      </div>
      <form className="later-custom" onSubmit={(event) => { event.preventDefault(); if (custom) pick(new Date(custom)); }}>
        <label>
          <span>Outro horário</span>
          <input type="datetime-local" value={custom} min={toLocalInput(new Date())} onChange={(event) => setCustom(event.target.value)} />
        </label>
        <button className="btn primary" disabled={busy || !custom}>Lembrar</button>
      </form>
    </Dialog>
  );
}

/** Selinho embaixo da mensagem marcada. */
export function LaterChip({ item, mine }) {
  const { cancel } = useLater();
  return (
    <div className={`later-chip ${mine ? "mine" : ""}`}>
      <AlarmClock size={13} />
      <span>Pra depois · {laterLabel(item.remindAt)}</span>
      <button onClick={() => cancel(item.id)} aria-label="Cancelar lembrete" title="Cancelar lembrete"><X size={12} /></button>
    </div>
  );
}

/** Lista na tela inicial: o que já tocou primeiro, depois o que vem. */
export function LaterList({ conversations, meId, onOpenMessage }) {
  const { items, cancel } = useLater();
  if (!items.length) return null;
  const titleOf = (id) => conversations.find((conversation) => conversation.id === id)?.title || "Conversa";
  return (
    <div className="home-later">
      <div className="home-recent-head"><h3>pra depois</h3></div>
      <div className="later-list">
        {items.map((item) => (
          <div key={item.id} className={`later-row ${item.firedAt ? "due" : ""}`}>
            <button className="later-main" onClick={() => onOpenMessage(item.conversationId, item.messageId)}>
              <span className="later-when"><AlarmClock size={14} /> {item.firedAt ? "agora" : laterLabel(item.remindAt)}</span>
              <span className="later-text ellipsis"><strong>{item.senderId === meId ? "Você" : item.senderName.split(" ")[0]}:</strong> {item.preview}</span>
              <small className="ellipsis">em {titleOf(item.conversationId)}</small>
            </button>
            <button className="icon-btn tiny" onClick={() => cancel(item.id)} aria-label={item.firedAt ? "Dispensar" : "Cancelar lembrete"} title={item.firedAt ? "Dispensar" : "Cancelar lembrete"}><X size={15} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
