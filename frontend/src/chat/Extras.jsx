import React, { useEffect, useState } from "react";
import { BarChart3, CalendarClock, Check, Gamepad2, Pencil, Plus, Trash2, X } from "lucide-react";
import { whenLabel } from "../lib/games.js";
import { api } from "../lib/api.js";
import { Avatar, Dialog, IconButton, Spinner } from "../ui/index.jsx";

/* ───────────── Enquete ───────────── */

export function PollDialog({ token, conversationId, onClose, toast }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);
  const valid = question.trim() && options.filter((item) => item.trim()).length >= 2;

  async function create() {
    setBusy(true);
    try {
      await api(`/api/conversations/${conversationId}/polls`, { token, method: "POST", json: { question, options, multi } });
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title="nova enquete" onClose={onClose} actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!valid || busy} onClick={create}>{busy ? <Spinner /> : "Enviar enquete"}</button>
    </>}>
      <div className="form-stack">
        <label className="field">
          <span>Pergunta</span>
          <input autoFocus maxLength={200} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ex.: Melhor horário para a reunião?" />
        </label>
        <div className="poll-options-edit">
          <span className="setting-label">Opções</span>
          {options.map((option, index) => (
            <div key={index} className="poll-option-edit">
              <input
                maxLength={100}
                value={option}
                placeholder={`Opção ${index + 1}`}
                onChange={(event) => {
                  const next = [...options];
                  next[index] = event.target.value;
                  if (index === options.length - 1 && event.target.value && options.length < 12) next.push("");
                  setOptions(next);
                }}
              />
              {options.length > 2 && (
                <IconButton label="Remover opção" className="tiny" onClick={() => setOptions(options.filter((_, itemIndex) => itemIndex !== index))}><X size={15} /></IconButton>
              )}
            </div>
          ))}
        </div>
        <label className="check-row">
          <input type="checkbox" checked={multi} onChange={(event) => setMulti(event.target.checked)} />
          Permitir mais de uma resposta
        </label>
      </div>
    </Dialog>
  );
}

export function PollCard({ message, meId, token, usersById, toast }) {
  const { poll } = message;
  const [showVoters, setShowVoters] = useState(false);
  const voters = new Set(poll.options.flatMap((option) => option.votes));
  const total = voters.size;
  const mine = poll.options.map((option, index) => (option.votes.includes(meId) ? index : -1)).filter((index) => index >= 0);
  const max = Math.max(1, ...poll.options.map((option) => option.votes.length));

  async function vote(index) {
    let choices;
    if (poll.multi) choices = mine.includes(index) ? mine.filter((item) => item !== index) : [...mine, index];
    else choices = mine.includes(index) ? [] : [index];
    try {
      await api(`/api/messages/${message.id}/vote`, { token, method: "POST", json: { choices } });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <div className="poll">
      <div className="poll-title"><BarChart3 size={16} /> <strong>{message.content}</strong></div>
      <small className="poll-hint">{poll.multi ? "Escolha uma ou mais opções" : "Escolha uma opção"}</small>
      {poll.options.map((option, index) => {
        const chosen = option.votes.includes(meId);
        const pct = total ? Math.round((option.votes.length / total) * 100) : 0;
        return (
          <button key={index} className={`poll-option ${chosen ? "chosen" : ""}`} onClick={() => vote(index)}>
            <span className={`poll-check ${poll.multi ? "square" : ""}`}>{chosen && <Check size={13} strokeWidth={3} />}</span>
            <span className="poll-text">
              <span className="poll-row"><span>{option.text}</span><em>{option.votes.length}</em></span>
              <span className="poll-bar"><i style={{ width: `${(option.votes.length / max) * 100}%` }} /></span>
            </span>
            <span className="poll-pct">{pct}%</span>
          </button>
        );
      })}
      <button className="poll-voters-btn" onClick={() => setShowVoters(!showVoters)}>
        {total === 0 ? "Ninguém votou ainda" : `${total} ${total === 1 ? "pessoa votou" : "pessoas votaram"} · ${showVoters ? "esconder" : "ver votos"}`}
      </button>
      {showVoters && total > 0 && (
        <div className="poll-voters">
          {poll.options.map((option, index) => option.votes.length > 0 && (
            <div key={index}>
              <small>{option.text}</small>
              <span>{option.votes.map((id) => (id === meId ? "Você" : usersById.get(id)?.displayName.split(" ")[0] || "?")).join(", ")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── Mensagens agendadas ───────────── */

function toLocalInput(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function preset(kind) {
  const date = new Date();
  if (kind === "hour") date.setHours(date.getHours() + 1, date.getMinutes(), 0, 0);
  if (kind === "tomorrow") { date.setDate(date.getDate() + 1); date.setHours(9, 0, 0, 0); }
  if (kind === "monday") { date.setDate(date.getDate() + (((8 - date.getDay()) % 7) || 7)); date.setHours(9, 0, 0, 0); }
  return toLocalInput(date);
}

export function ScheduleDialog({ token, conversationId, initialText = "", editing = null, onClose, onScheduled, toast }) {
  const [text, setText] = useState(editing ? editing.content : initialText);
  const [when, setWhen] = useState(editing ? toLocalInput(new Date(editing.sendAt)) : preset("hour"));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const json = { content: text, sendAt: new Date(when).toISOString() };
      if (editing) await api(`/api/scheduled/${editing.id}`, { token, method: "PATCH", json });
      else await api(`/api/conversations/${conversationId}/scheduled`, { token, method: "POST", json });
      toast(`Mensagem ${editing ? "reagendada" : "agendada"} para ${new Date(when).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.`);
      onScheduled?.();
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title={editing ? "editar agendamento" : "agendar mensagem"} onClose={onClose} actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!text.trim() || busy} onClick={save}>{busy ? <Spinner /> : <><CalendarClock size={16} /> {editing ? "Salvar" : "Agendar"}</>}</button>
    </>}>
      <div className="form-stack">
        <label className="field">
          <span>Mensagem</span>
          <textarea autoFocus rows={3} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <label className="field">
          <span>Enviar em</span>
          <input type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(event) => setWhen(event.target.value)} />
        </label>
        <div className="due-shortcuts">
          {[["hour", "em 1 hora"], ["tomorrow", "amanhã 9h"], ["monday", "segunda 9h"]].map(([id, label]) => (
            <button key={id} type="button" className={`chip-btn ${when === preset(id) ? "on" : ""}`} onClick={() => setWhen(preset(id))}>{label}</button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function ScheduledBar({ token, conversationId, version, toast }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api(`/api/conversations/${conversationId}/scheduled`, { token }).then((data) => setItems(data.scheduled)).catch(() => {});
  }, [conversationId, token, version, reload]);

  // Some sozinho quando o horário passa.
  useEffect(() => {
    if (!items.length) return undefined;
    const timer = setInterval(() => setItems((current) => current.filter((item) => new Date(item.sendAt) > new Date())), 15000);
    return () => clearInterval(timer);
  }, [items.length]);

  if (!items.length) return null;
  return (
    <>
      <button className="scheduled-bar" onClick={() => setOpen(true)}>
        <CalendarClock size={15} /> {items.length} {items.length === 1 ? "mensagem agendada" : "mensagens agendadas"}
      </button>
      {open && (
        <Dialog title="mensagens agendadas" onClose={() => setOpen(false)} actions={<button className="btn ghost" onClick={() => setOpen(false)}>Fechar</button>}>
          <div className="scheduled-list">
            {items.map((item) => (
              <div key={item.id} className="scheduled-item">
                <span className="row-main">
                  <strong>{new Date(item.sendAt).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</strong>
                  <small className="ellipsis-2">{item.content}</small>
                </span>
                <IconButton label="Editar" onClick={() => setEditing(item)}><Pencil size={17} /></IconButton>
                <IconButton label="Cancelar envio" className="danger" onClick={async () => {
                  await api(`/api/scheduled/${item.id}`, { token, method: "DELETE" }).catch((error) => toast(error.message, "error"));
                  setItems((current) => current.filter((row) => row.id !== item.id));
                }}><Trash2 size={17} /></IconButton>
              </div>
            ))}
          </div>
        </Dialog>
      )}
      {editing && (
        <ScheduleDialog
          token={token}
          conversationId={conversationId}
          editing={editing}
          onClose={() => setEditing(null)}
          onScheduled={() => setReload((value) => value + 1)}
          toast={toast}
        />
      )}
    </>
  );
}

/* ───────────── Bora jogar? ───────────── */

const RECENT_GAMES_KEY = "vychat_recent_games";
const recentGames = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_GAMES_KEY) || "[]").slice(0, 6);
  } catch {
    return [];
  }
};

function gamePreset(kind) {
  const date = new Date();
  if (kind === "now") return toLocalInput(date);
  if (kind === "30") date.setMinutes(date.getMinutes() + 30);
  if (kind === "21" || kind === "22") {
    date.setHours(Number(kind), 0, 0, 0);
    if (date < new Date()) date.setDate(date.getDate() + 1);
  }
  return toLocalInput(date);
}

export function GameDialog({ token, conversationId, onClose, toast }) {
  const [game, setGame] = useState(() => recentGames()[0] || "");
  const [when, setWhen] = useState(gamePreset("21"));
  const [slots, setSlots] = useState("");
  const [busy, setBusy] = useState(false);
  const recents = recentGames();

  async function save() {
    setBusy(true);
    try {
      await api(`/api/conversations/${conversationId}/games`, { token, method: "POST", json: { game, startsAt: new Date(when).toISOString(), slots: slots ? Number(slots) : null } });
      localStorage.setItem(RECENT_GAMES_KEY, JSON.stringify([game.trim(), ...recents.filter((item) => item.toLowerCase() !== game.trim().toLowerCase())].slice(0, 6)));
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title="bora jogar?" onClose={onClose} actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!game.trim() || busy} onClick={save}>{busy ? <Spinner /> : <><Gamepad2 size={16} /> Chamar a galera</>}</button>
    </>}>
      <div className="form-stack">
        <label className="field">
          <span>Jogo</span>
          <input autoFocus value={game} maxLength={60} placeholder="Valorant, Minecraft…" onChange={(event) => setGame(event.target.value)} />
        </label>
        {recents.length > 0 && (
          <div className="due-shortcuts">
            {recents.map((name) => <button key={name} type="button" className={`chip-btn ${game === name ? "on" : ""}`} onClick={() => setGame(name)}>{name}</button>)}
          </div>
        )}
        <label className="field">
          <span>Quando</span>
          <input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
        </label>
        <div className="due-shortcuts">
          {[["now", "agora"], ["30", "em 30 min"], ["21", "21h"], ["22", "22h"]].map(([id, label]) => (
            <button key={id} type="button" className={`chip-btn ${when === gamePreset(id) ? "on" : ""}`} onClick={() => setWhen(gamePreset(id))}>{label}</button>
          ))}
        </div>
        <label className="field">
          <span>Vagas (opcional)</span>
          <input type="number" min="2" max="50" value={slots} placeholder="sem limite" onChange={(event) => setSlots(event.target.value)} />
        </label>
      </div>
    </Dialog>
  );
}

const GAME_ANSWERS = [["yes", "tô dentro"], ["maybe", "talvez"], ["no", "não"]];

export function GameCard({ message, meId, token, usersById, toast, onJoinCall, callActive }) {
  const { game } = message;
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  const mine = game.yes.includes(meId) ? "yes" : game.maybe.includes(meId) ? "maybe" : game.no.includes(meId) ? "no" : null;
  const full = game.slots && game.yes.length >= game.slots;
  const label = whenLabel(game.startsAt);
  const started = label === "começou" || label === "agora";
  const name = (id) => (id === meId ? "Você" : usersById?.get(id)?.displayName || "Alguém");

  async function answer(value) {
    try {
      await api(`/api/messages/${message.id}/game-answer`, { token, method: "POST", json: { answer: value } });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <div className="game-card">
      <div className="game-top">
        <span className="game-icon"><Gamepad2 size={22} /></span>
        <span className="game-title">
          <strong>{game.title}</strong>
          <small className={started ? "live" : ""}>{label}{game.slots ? ` · ${game.yes.length}/${game.slots} vagas` : ""}</small>
        </span>
      </div>
      {game.yes.length > 0 && (
        <div className="game-people">
          <span className="game-faces">
            {game.yes.slice(0, 6).map((id) => {
              const user = usersById?.get(id);
              return <Avatar key={id} src={user?.avatarUrl} name={user?.displayName || "?"} size={24} tint={id} />;
            })}
          </span>
          <small>{game.yes.map(name).join(", ")}{game.maybe.length ? ` · talvez: ${game.maybe.map(name).join(", ")}` : ""}</small>
        </div>
      )}
      <div className="game-answers" role="radiogroup" aria-label="Sua resposta">
        {GAME_ANSWERS.map(([value, text]) => (
          <button key={value} role="radio" aria-checked={mine === value} className={mine === value ? "on" : ""}
            disabled={value === "yes" && full && mine !== "yes"} onClick={() => answer(value)}>
            {value === "yes" && full && mine !== "yes" ? "lotado" : text}
          </button>
        ))}
      </div>
      {started && mine === "yes" && (
        <button className="btn primary game-join" onClick={onJoinCall}>{callActive ? "Entrar na chamada" : "Começar a chamada"}</button>
      )}
    </div>
  );
}
