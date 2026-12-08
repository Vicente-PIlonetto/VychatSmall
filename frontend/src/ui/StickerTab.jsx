import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { BUILTIN_STICKERS, createSticker } from "../lib/sticker.js";
import { Spinner } from "./index.jsx";

export default function StickerTab({ token, onPick, toast }) {
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api("/api/stickers", { token }).then((data) => setMine(data.stickers)).catch(() => setMine([]));
  }, [token]);

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    try {
      const sticker = await createSticker(token, file);
      setMine((current) => [sticker, ...(current || []).filter((item) => item.id !== sticker.id)]);
    } catch (error) {
      toast?.(error.message || "Não foi possível criar a figurinha.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(sticker) {
    setMine((current) => current.filter((item) => item.id !== sticker.id));
    await api(`/api/stickers/${sticker.id}`, { token, method: "DELETE" }).catch(() => {});
  }

  return (
    <div className="emoji-grid sticker-grid">
      <section>
        <h4>
          Suas figurinhas
          {mine?.length > 0 && <button className="link-btn" onClick={() => setEditing(!editing)}>{editing ? "pronto" : "editar"}</button>}
        </h4>
        <div className="sticker-cells">
          <button className="sticker-add" onClick={() => fileRef.current?.click()} disabled={busy} title="Criar figurinha a partir de uma imagem">
            {busy ? <Spinner /> : <><Plus size={22} /><small>criar</small></>}
          </button>
          {mine?.map((sticker) => (
            <button key={sticker.id} className={`sticker-cell ${editing ? "editing" : ""}`} onClick={() => (editing ? remove(sticker) : onPick(sticker.url))}>
              <img src={sticker.url} alt="" loading="lazy" />
              {editing && <span className="sticker-remove"><Trash2 size={14} /></span>}
            </button>
          ))}
        </div>
        {mine?.length === 0 && <p className="emoji-empty small">Crie a partir de qualquer imagem, ou salve as que receber pelo menu da mensagem.</p>}
      </section>
      <section>
        <h4>VyChat</h4>
        <div className="sticker-cells">
          {BUILTIN_STICKERS.map((url) => (
            <button key={url} className="sticker-cell" onClick={() => onPick(url)}><img src={url} alt="" loading="lazy" /></button>
          ))}
        </div>
      </section>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => {
        upload(event.target.files?.[0]);
        event.target.value = "";
      }} />
    </div>
  );
}
