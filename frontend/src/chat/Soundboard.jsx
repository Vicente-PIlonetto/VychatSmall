import React, { useEffect, useRef, useState } from "react";
import { Plus, Sparkles, Trash2, Volume2 } from "lucide-react";
import { api, uploadWithProgress } from "../lib/api.js";
import { getVolume, MAX_VOLUME, setVolume } from "../lib/volumes.js";
import { Dialog, IconButton, PopMenu, Spinner } from "../ui/index.jsx";

/* ───────────── Soundboard: sons curtos tocados por todos na chamada ───────────── */

const MAX_SECONDS = 6;
const VOLUME_KEY = "__soundboard";
const cache = new Map();

async function soundUrl(token, id) {
  if (!cache.has(id)) {
    cache.set(id, fetch(`/api/sounds/${id}/file`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error("som indisponível"))))
      .then((blob) => URL.createObjectURL(blob))
      .catch((error) => {
        cache.delete(id);
        throw error;
      }));
  }
  return cache.get(id);
}

/** Toca um som do soundboard neste aparelho (para no máximo em 6 s). */
export async function playSound(token, id) {
  try {
    const audio = new Audio(await soundUrl(token, id));
    audio.volume = Math.min(1, getVolume(VOLUME_KEY));
    await audio.play();
    setTimeout(() => audio.pause(), MAX_SECONDS * 1000);
  } catch {
    // som que não toca não atrapalha a chamada
  }
}

function audioDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(audio.duration);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(NaN);
    };
    audio.src = url;
  });
}

function AddSoundDialog({ token, onClose, toast }) {
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  async function pick(next) {
    if (!next) return;
    if (next.size > 512 * 1024) return toast("Som grande demais: até 512 KB.", "error");
    const seconds = await audioDuration(next);
    if (!Number.isFinite(seconds)) return toast("Não consegui ler esse áudio. Tente mp3, ogg, wav ou m4a.", "error");
    if (seconds > MAX_SECONDS + 0.5) return toast(`O som precisa ter até ${MAX_SECONDS} segundos.`, "error");
    setFile(next);
    if (!name) setName(next.name.replace(/\.[^.]+$/, "").slice(0, 24));
  }

  async function save() {
    setBusy(true);
    const body = new FormData();
    body.append("name", name);
    body.append("emoji", emoji);
    body.append("file", file);
    try {
      await uploadWithProgress("/api/sounds", { token, body });
      toast("Som adicionado ao soundboard.");
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title="novo som" onClose={onClose} actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!file || !name.trim() || busy} onClick={save}>{busy ? <Spinner /> : "Adicionar"}</button>
    </>}>
      <div className="form-stack">
        <label className="field">
          <span>Arquivo de áudio (até {MAX_SECONDS} s, 512 KB)</span>
          <input type="file" accept="audio/*" onChange={(event) => pick(event.target.files?.[0])} />
        </label>
        <div className="sound-name-row">
          <label className="field sound-emoji">
            <span>Emoji</span>
            <input value={emoji} maxLength={4} placeholder="🔊" onChange={(event) => setEmoji(event.target.value)} />
          </label>
          <label className="field">
            <span>Nome</span>
            <input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} />
          </label>
        </div>
      </div>
    </Dialog>
  );
}

export function SoundboardButton({ token, socket, me, deafened, toast }) {
  const [menu, setMenu] = useState(null);
  const [sounds, setSounds] = useState([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [volume, setLocalVolume] = useState(() => Math.min(1, getVolume(VOLUME_KEY)));
  const loaded = useRef(false);

  const load = () => api("/api/sounds", { token }).then((data) => setSounds(data.sounds)).catch(() => {});

  useEffect(() => {
    if (!socket) return undefined;
    const changed = () => loaded.current && load();
    socket.on("sounds:changed", changed);
    return () => socket.off("sounds:changed", changed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, token]);

  function open(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ x: rect.left, y: rect.top - 8 });
    setEditing(false);
    loaded.current = true;
    load();
  }

  return (
    <>
      <IconButton label="Soundboard" className={menu ? "on" : ""} onClick={open} disabled={deafened} title={deafened ? "Volte a ouvir para usar o soundboard" : "Soundboard"}>
        <Sparkles size={18} />
      </IconButton>
      {menu && (
        <PopMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="soundboard">
          <div className="soundboard-head">
            <strong>soundboard</strong>
            {sounds.some((sound) => sound.uploadedBy === me.id || me.role === "admin") && (
              <button className="link-btn" onClick={() => setEditing(!editing)}>{editing ? "pronto" : "editar"}</button>
            )}
          </div>
          <div className="soundboard-grid">
            {sounds.map((sound) => {
              const mine = sound.uploadedBy === me.id || me.role === "admin";
              return (
                <button
                  key={sound.id}
                  className={`sound-pad ${editing && mine ? "removable" : ""}`}
                  disabled={editing && !mine}
                  onClick={async () => {
                    if (!editing) return socket.emit("voice:sound", { soundId: sound.id });
                    await api(`/api/sounds/${sound.id}`, { token, method: "DELETE" }).catch((error) => toast(error.message, "error"));
                    load();
                  }}
                  title={editing ? `Apagar "${sound.name}"` : sound.name}
                >
                  <span className="sound-emoji-big">{editing && mine ? <Trash2 size={18} /> : sound.emoji || "🔊"}</span>
                  <span className="ellipsis">{sound.name}</span>
                </button>
              );
            })}
            <button className="sound-pad add" onClick={() => { setMenu(null); setAdding(true); }}>
              <span className="sound-emoji-big"><Plus size={18} /></span>
              <span>adicionar</span>
            </button>
          </div>
          {!sounds.length && <p className="soundboard-empty">Ainda não tem sons. Adicione o primeiro!</p>}
          <label className="soundboard-volume" title="Volume do soundboard para você">
            <Volume2 size={16} />
            <input type="range" min="0" max="1" step="0.05" value={volume} aria-label="Volume do soundboard"
              onChange={(event) => setLocalVolume(setVolume(VOLUME_KEY, event.target.value))} />
          </label>
        </PopMenu>
      )}
      {adding && <AddSoundDialog token={token} onClose={() => setAdding(false)} toast={toast} />}
    </>
  );
}

/** Controle de volume de uma pessoa da chamada. */
export function PersonVolume({ x, y, user, onChange, onClose }) {
  const [value, setValue] = useState(() => getVolume(user.id));
  return (
    <PopMenu x={x} y={y} onClose={onClose} className="person-volume">
      <strong className="ellipsis">{user.displayName}</strong>
      <label>
        <Volume2 size={16} />
        <input type="range" min="0" max={MAX_VOLUME} step="0.05" value={value} aria-label={`Volume de ${user.displayName}`}
          onChange={(event) => {
            const next = Number(event.target.value);
            setValue(next);
            onChange(next);
          }} />
        <span className="volume-pct">{Math.round(value * 100)}%</span>
      </label>
    </PopMenu>
  );
}
