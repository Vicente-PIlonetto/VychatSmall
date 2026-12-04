import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, CornerDownRight, ListChecks, Pencil, Plus, Trash2, X } from "lucide-react";
import { api } from "../lib/api.js";
import { Avatar, Dialog, IconButton, Spinner } from "../ui/index.jsx";
import { plainText } from "./Message.jsx";

export function todayKey(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dueInfo(dueDate, done) {
  if (!dueDate) return null;
  const today = todayKey();
  if (!done && dueDate < today) return { tone: "late", label: `atrasada · ${formatDue(dueDate)}` };
  if (dueDate === today) return { tone: done ? "" : "today", label: "hoje" };
  if (dueDate === todayKey(1)) return { tone: "", label: "amanhã" };
  return { tone: "", label: formatDue(dueDate) };
}

function formatDue(dueDate) {
  const [year, month, day] = dueDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const sameYear = year === new Date().getFullYear();
  return date.toLocaleDateString("pt-BR", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).replace(".", "");
}

const STATUS_LABEL = { todo: "a fazer", doing: "em andamento", done: "concluída" };

export function bucketTasks(tasks) {
  const today = todayKey();
  const buckets = { late: [], today: [], next: [], none: [], done: [] };
  tasks.forEach((task) => {
    if (task.status === "done") buckets.done.push(task);
    else if (!task.dueDate) buckets.none.push(task);
    else if (task.dueDate < today) buckets.late.push(task);
    else if (task.dueDate === today) buckets.today.push(task);
    else buckets.next.push(task);
  });
  return buckets;
}

export const BUCKET_LABELS = [
  ["late", "atrasadas", "late"],
  ["today", "para hoje", "today"],
  ["next", "próximas", ""],
  ["none", "sem prazo", ""],
  ["done", "concluídas", ""]
];

export function TaskItem({ task, index = 0, meId, showWhere, onToggle, onCycle, onEdit, onOpenSource, onOpen }) {
  const done = task.status === "done";
  const due = dueInfo(task.dueDate, done);
  return (
    <div className={`task ${done ? "done" : ""}`} style={{ "--i": Math.min(index, 10) }} onClick={onOpen}>
      <button
        className="task-check"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? "Reabrir" : "Concluir"}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(task);
        }}
      >
        <Check size={15} strokeWidth={3} />
      </button>
      <div className="task-body">
        <span className="task-title">{task.title}</span>
        <span className="task-meta">
          {showWhere && task.conversationTitle && <span className="task-where">{task.conversationTitle}</span>}
          {task.assignee ? (
            <span className="who">
              <Avatar src={task.assignee.avatarUrl} name={task.assignee.displayName} size={18} tint={task.assignee.id} />
              {task.assignee.id === meId ? "você" : task.assignee.displayName.split(" ")[0]}
            </span>
          ) : <span>sem responsável</span>}
          {due && <span className={`due ${due.tone}`}><CalendarDays size={12} /> {due.label}</span>}
          {!done && onCycle && (
            <button className={`status-chip ${task.status}`} onClick={(event) => {
              event.stopPropagation();
              onCycle(task);
            }} title="Mudar situação">{STATUS_LABEL[task.status]}</button>
          )}
          {task.notes && <span title={task.notes}>· com notas</span>}
        </span>
      </div>
      <span className="task-actions">
        {task.sourceMessageId && onOpenSource && (
          <IconButton label="Ver mensagem de origem" className="tiny" onClick={(event) => {
            event.stopPropagation();
            onOpenSource(task.sourceMessageId);
          }}><CornerDownRight size={16} /></IconButton>
        )}
        {onEdit && (
          <IconButton label="Editar" className="tiny" onClick={(event) => {
            event.stopPropagation();
            onEdit(task);
          }}><Pencil size={15} /></IconButton>
        )}
      </span>
    </div>
  );
}

export default function TasksPanel({ token, me, entry, version, draft, onDraftUsed, onClose, onJump, toast }) {
  const { conversation } = entry;
  const [tasks, setTasks] = useState(null);
  const [tab, setTab] = useState("open");
  const [form, setForm] = useState(null);
  const [editing, setEditing] = useState(null);

  async function load() {
    try {
      const data = await api(`/api/conversations/${conversation.id}/tasks`, { token });
      setTasks(data.tasks);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id, version]);

  useEffect(() => {
    if (!draft) return;
    setTab("open");
    setForm({
      title: plainText(draft.content || "").slice(0, 200) || (draft.attachments?.[0]?.originalName ?? ""),
      assigneeId: "",
      dueDate: "",
      notes: "",
      sourceMessageId: draft.id,
      sourcePreview: `${draft.senderId === me.id ? "Você" : draft.senderName}: ${plainText(draft.content || "") || "anexo"}`
    });
    onDraftUsed();
  }, [draft]);

  async function toggle(task) {
    const status = task.status === "done" ? "todo" : "done";
    setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status } : item)));
    try {
      await api(`/api/tasks/${task.id}`, { token, method: "PATCH", json: { status } });
    } catch (error) {
      toast(error.message, "error");
      load();
    }
  }

  async function cycle(task) {
    const status = task.status === "todo" ? "doing" : "todo";
    setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status } : item)));
    await api(`/api/tasks/${task.id}`, { token, method: "PATCH", json: { status } }).catch((error) => toast(error.message, "error"));
  }

  const visible = useMemo(() => {
    if (!tasks) return [];
    if (tab === "mine") return tasks.filter((task) => task.assignee?.id === me.id && task.status !== "done");
    if (tab === "done") return tasks.filter((task) => task.status === "done");
    return tasks.filter((task) => task.status !== "done");
  }, [tasks, tab, me.id]);
  const buckets = bucketTasks(visible);
  const counts = {
    open: tasks?.filter((task) => task.status !== "done").length || 0,
    mine: tasks?.filter((task) => task.assignee?.id === me.id && task.status !== "done").length || 0,
    done: tasks?.filter((task) => task.status === "done").length || 0
  };

  let index = 0;
  return (
    <>
      <header className="aside-header">
        <IconButton label="Fechar" onClick={onClose}><X size={20} /></IconButton>
        <h2>pendências</h2>
      </header>
      <div className="tasks-tabs" role="tablist">
        {[["open", "abertas"], ["mine", "minhas"], ["done", "concluídas"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}{counts[id] > 0 && <sup>{counts[id]}</sup>}
          </button>
        ))}
      </div>
      <div className="aside-body">
        {tab !== "done" && (
          <div className="task-new">
            {form ? (
              <TaskForm
                token={token}
                members={conversation.members}
                meId={me.id}
                initial={form}
                onCancel={() => setForm(null)}
                onSaved={() => {
                  setForm(null);
                  load();
                }}
                conversationId={conversation.id}
                toast={toast}
              />
            ) : (
              <button className="task-new-btn" onClick={() => setForm({ title: "", assigneeId: "", dueDate: "", notes: "" })}>
                <Plus size={18} /> Nova pendência
              </button>
            )}
          </div>
        )}
        {!tasks && <div className="center-pad"><Spinner /></div>}
        {tasks && visible.length === 0 && (
          <div className="list-empty">
            <ListChecks size={28} />
            <p>{tab === "done" ? "Nada concluído ainda." : tab === "mine" ? "Nada com você por aqui." : "Nenhuma pendência aberta. Crie uma ou transforme uma mensagem em pendência pelo menu dela."}</p>
          </div>
        )}
        {BUCKET_LABELS.map(([key, label, tone]) => buckets[key].length > 0 && (
          <section key={key}>
            {tab !== "done" && <p className={`task-group-label ${tone}`}>{label} · {buckets[key].length}</p>}
            {buckets[key].map((task) => (
              <TaskItem
                key={task.id}
                index={index++}
                task={task}
                meId={me.id}
                onToggle={toggle}
                onCycle={cycle}
                onEdit={setEditing}
                onOpen={() => setEditing(task)}
                onOpenSource={onJump}
              />
            ))}
          </section>
        ))}
      </div>
      {editing && (
        <TaskDialog
          token={token}
          task={editing}
          members={conversation.members}
          meId={me.id}
          canDelete={editing.createdBy === me.id || conversation.myRole === "admin"}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          toast={toast}
        />
      )}
    </>
  );
}

function TaskFields({ value, onChange, members, meId, autoFocus }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  return (
    <>
      <label className="field">
        <span>O que precisa ser feito</span>
        <input autoFocus={autoFocus} maxLength={200} value={value.title} onChange={set("title")} placeholder="Ex.: revisar a proposta do cliente" />
      </label>
      <div className="form-row">
        <label className="field">
          <span>Responsável</span>
          <select value={value.assigneeId} onChange={set("assigneeId")}>
            <option value="">Ninguém</option>
            {members.filter((member) => !member.deletedAt).map((member) => (
              <option key={member.id} value={member.id}>{member.id === meId ? "Eu" : member.displayName}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Prazo</span>
          <input type="date" value={value.dueDate} onChange={set("dueDate")} />
        </label>
      </div>
      <div className="due-shortcuts">
        {[["hoje", 0], ["amanhã", 1], ["em 1 semana", 7]].map(([label, offset]) => (
          <button key={label} type="button" className={`chip-btn ${value.dueDate === todayKey(offset) ? "on" : ""}`} onClick={() => onChange({ ...value, dueDate: todayKey(offset) })}>{label}</button>
        ))}
        {value.dueDate && <button type="button" className="chip-btn" onClick={() => onChange({ ...value, dueDate: "" })}>sem prazo</button>}
      </div>
      <label className="field">
        <span>Notas</span>
        <textarea maxLength={2000} rows={2} value={value.notes} onChange={set("notes")} placeholder="Detalhes, links, critérios…" />
      </label>
    </>
  );
}

function TaskForm({ token, conversationId, members, meId, initial, onCancel, onSaved, toast }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);

  useEffect(() => setValue(initial), [initial]);

  async function submit(event) {
    event.preventDefault();
    if (!value.title.trim()) return;
    setBusy(true);
    try {
      await api(`/api/conversations/${conversationId}/tasks`, {
        token,
        method: "POST",
        json: { title: value.title, assigneeId: value.assigneeId || null, dueDate: value.dueDate || null, notes: value.notes, sourceMessageId: value.sourceMessageId || null }
      });
      onSaved();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <form ref={ref} className="task-form" onSubmit={submit}>
      {value.sourcePreview && <p className="task-source ellipsis">{value.sourcePreview}</p>}
      <TaskFields value={value} onChange={setValue} members={members} meId={meId} autoFocus />
      <footer>
        <button type="button" className="btn ghost small" onClick={onCancel}>Cancelar</button>
        <button className="btn primary small" disabled={!value.title.trim() || busy}>{busy ? <Spinner size={14} /> : "Criar pendência"}</button>
      </footer>
    </form>
  );
}

function TaskDialog({ token, task, members, meId, canDelete, onClose, onSaved, toast }) {
  const [value, setValue] = useState({ title: task.title, assigneeId: task.assignee?.id || "", dueDate: task.dueDate || "", notes: task.notes || "" });
  const [status, setStatus] = useState(task.status);

  async function save() {
    try {
      await api(`/api/tasks/${task.id}`, { token, method: "PATCH", json: { ...value, assigneeId: value.assigneeId || null, dueDate: value.dueDate || null, status } });
      onSaved();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function remove() {
    try {
      await api(`/api/tasks/${task.id}`, { token, method: "DELETE" });
      toast("Pendência apagada.");
      onSaved();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <Dialog title="pendência" onClose={onClose} actions={<>
      {canDelete && <button className="btn danger-text" onClick={remove}><Trash2 size={16} /> Apagar</button>}
      <span style={{ flex: 1 }} />
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" onClick={save} disabled={!value.title.trim()}>Salvar</button>
    </>}>
      <div className="form-stack">
        <div className="segmented">
          {Object.entries(STATUS_LABEL).map(([id, label]) => (
            <button key={id} type="button" className={status === id ? "on" : ""} onClick={() => setStatus(id)}>{label}</button>
          ))}
        </div>
        <TaskFields value={value} onChange={setValue} members={members} meId={meId} />
        <p className="hint">Criada por {task.createdBy === meId ? "você" : task.createdByName} em {new Date(task.createdAt).toLocaleDateString("pt-BR")}.</p>
      </div>
    </Dialog>
  );
}
