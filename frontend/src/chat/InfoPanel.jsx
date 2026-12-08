import React, { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Download, FileText, Wallet, LogOut, MessageSquare, Pencil, Search, ShieldCheck, Trash2, UserMinus, UserPlus, X } from "lucide-react";
import { api, fileUrl } from "../lib/api.js";
import { fileSize, formatTime, lastSeenLabel, listDate, nameColor } from "../lib/format.js";
import { Avatar, Dialog, IconButton, MenuItem, PopMenu, Spinner } from "../ui/index.jsx";
import { PhotoPicker } from "./Sidebar.jsx";
import { Toggle } from "./Settings.jsx";
import { plainText } from "./Message.jsx";
import { statusLine } from "../lib/status.js";

export default function InfoPanel({ mode, ...props }) {
  return (
    <aside className="aside" key={mode}>
      {mode === "search" ? <SearchPanel {...props} /> : <DetailsPanel {...props} />}
    </aside>
  );
}

function SearchPanel({ entry, me, onClose, onJump }) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const results = useMemo(() => (normalized
    ? entry.messages
        .filter((message) => message.kind === "text" && !message.deletedAt && `${message.content} ${message.attachments?.map((file) => file.originalName).join(" ")}`.toLowerCase().includes(normalized))
        .reverse()
    : []), [entry.messages, normalized]);

  return (
    <>
      <header className="aside-header">
        <IconButton label="Fechar" onClick={onClose}><X size={20} /></IconButton>
        <h2>Pesquisar mensagens</h2>
      </header>
      <div className="drawer-search">
        <label className="search-field">
          <Search size={17} />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar…" />
        </label>
      </div>
      <div className="aside-body">
        {!normalized && <p className="list-empty">Procure por palavras ou nomes de arquivos desta conversa.</p>}
        {normalized && results.length === 0 && <p className="list-empty">Nenhuma mensagem com “{query}”.</p>}
        {results.map((message) => (
          <button key={message.id} className="search-hit" onClick={() => onJump(message.id)}>
            <small>{listDate(message.createdAt)}{listDate(message.createdAt).includes(":") ? "" : ` · ${formatTime(message.createdAt)}`}</small>
            <span>
              {message.senderId === me.id ? "Você: " : entry.conversation.type === "group" ? `${message.senderName}: ` : ""}
              <Highlight text={plainText(message.content) || message.attachments?.[0]?.originalName || ""} query={normalized} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function Highlight({ text, query }) {
  const index = text.toLowerCase().indexOf(query);
  if (index < 0) return text;
  const start = Math.max(0, index - 30);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, index)}
      <mark>{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length, index + query.length + 80)}
    </>
  );
}

const DISAPPEARING_CHOICES = [
  [null, "Desligadas"],
  [60, "1 min"],
  [300, "5 min"],
  [3600, "1 hora"],
  [86400, "24 horas"],
  [604800, "7 dias"],
  [7776000, "90 dias"]
];

function DisappearingBlock({ token, conversation, canChange, run }) {
  const current = conversation.disappearingSeconds || null;
  const choose = (seconds) => {
    if (seconds === current) return;
    run(() => api(`/api/conversations/${conversation.id}/disappearing`, { token, method: "PATCH", json: { seconds } }));
  };
  return (
    <section className="info-block">
      <span className="block-label">mensagens temporárias</span>
      <div className="segmented disappearing-choices" role="radiogroup" aria-label="Mensagens temporárias">
        {DISAPPEARING_CHOICES.map(([seconds, label]) => (
          <button key={label} role="radio" aria-checked={seconds === current} className={seconds === current ? "on" : ""} disabled={!canChange} onClick={() => choose(seconds)}>{label}</button>
        ))}
      </div>
      <p className="muted small-hint">
        {canChange
          ? "Novas mensagens somem para todos depois do prazo, com anexos e prévias."
          : "Só admins do grupo podem mudar."}
      </p>
    </section>
  );
}

function DetailsPanel({ token, me, entry, online, usersById, summary, presenceOf, onClose, onOpenDirect, onLeft, onJump, onOpenTasks, onOpenCommissions, onOpenGallery, toast }) {
  const { conversation, messages } = entry;
  const isGroup = conversation.type === "group";
  const amAdmin = conversation.myRole === "admin";
  const peer = conversation.peer ? { ...conversation.peer, ...(usersById.get(conversation.peer.id) || {}) } : null;
  const [requests, setRequests] = useState([]);
  const [available, setAvailable] = useState([]);
  const [editingTitle, setEditingTitle] = useState(false);
  const [title, setTitle] = useState(conversation.title || "");
  const [memberMenu, setMemberMenu] = useState(null);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [editingDescription, setEditingDescription] = useState(false);
  const [description, setDescription] = useState(conversation.description || "");

  useEffect(() => {
    setDescription(conversation.description || "");
  }, [conversation.description]);

  const saveDescription = () => run(async () => {
    await api(`/api/groups/${conversation.id}`, { token, method: "PATCH", json: { description } });
    setEditingDescription(false);
  });

  useEffect(() => {
    setTitle(conversation.title || "");
  }, [conversation.title]);

  useEffect(() => {
    if (!isGroup) return;
    api(`/api/groups/${conversation.id}/settings`, { token })
      .then((data) => {
        setRequests(data.requests);
        setAvailable(data.availableUsers);
      })
      .catch(() => {});
  }, [conversation.id, conversation.members.length, isGroup, token]);

  const media = useMemo(() => messages
    .filter((message) => !message.deletedAt)
    .flatMap((message) => (message.attachments || []).filter((file) => file.kind === "image" && !file.localUrl).map((file) => ({ file, message })))
    .slice(-9)
    .reverse(), [messages]);

  async function run(action, success) {
    try {
      await action();
      if (success) toast(success);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const saveTitle = () => run(async () => {
    if (!title.trim() || title.trim() === conversation.title) return setEditingTitle(false);
    await api(`/api/groups/${conversation.id}`, { token, method: "PATCH", json: { title } });
    setEditingTitle(false);
  });

  const changePhoto = ({ file }) => run(async () => {
    const body = new FormData();
    body.append("avatar", file);
    const { avatarUrl } = await api("/api/avatars", { token, method: "POST", body });
    await api(`/api/groups/${conversation.id}`, { token, method: "PATCH", json: { avatarUrl } });
  });

  const decide = (request, approve) => run(async () => {
    await api(`/api/groups/join-requests/${request.id}`, { token, method: "PATCH", json: { approve } });
    setRequests((current) => current.filter((item) => item.id !== request.id));
  }, approve ? `${request.user.displayName} entrou no grupo.` : "Pedido recusado.");

  return (
    <>
      <header className="aside-header">
        <IconButton label="Fechar" onClick={onClose}><X size={20} /></IconButton>
        <h2>{isGroup ? "Dados do grupo" : "Dados do contato"}</h2>
      </header>
      <div className="aside-body">
        <section className={`info-hero ${!isGroup ? "has-cover" : ""}`}>
          {!isGroup && (
            <div className="info-cover" aria-hidden="true" style={{ "--tile": nameColor(peer?.id || ""), backgroundImage: peer?.coverUrl ? `url("${peer.coverUrl}")` : undefined }} />
          )}
          {isGroup ? (
            <PhotoPicker url={conversation.avatarUrl} name={conversation.title} tint={conversation.id} onPick={changePhoto} disabled={!amAdmin} />
          ) : (
            <Avatar src={peer?.avatarUrl} name={peer?.displayName} size={132} tint={peer?.id} />
          )}
          {editingTitle ? (
            <div className="inline-edit center">
              <input autoFocus maxLength={60} value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter") saveTitle();
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setEditingTitle(false);
                }
              }} />
              <IconButton label="Salvar" onClick={saveTitle}><Check size={18} /></IconButton>
            </div>
          ) : (
            <h3 className="info-name">
              {isGroup ? conversation.title : peer?.displayName}
              {isGroup && amAdmin && <IconButton label="Renomear grupo" className="tiny" onClick={() => setEditingTitle(true)}><Pencil size={15} /></IconButton>}
            </h3>
          )}
          <p className="info-sub">
            {isGroup
              ? `Grupo · ${conversation.members.length} ${conversation.members.length === 1 ? "participante" : "participantes"}`
              : `@${peer?.username} · ${online.has(peer?.id) ? statusLine(peer, true) : lastSeenLabel(peer?.lastSeenAt) || "offline"}`}
          </p>
        </section>

        {isGroup && conversation.workTools && (
          <section className="info-block">
            <span className="block-label">
              sobre o projeto
              {amAdmin && !editingDescription && <IconButton label="Editar descrição" className="tiny" onClick={() => setEditingDescription(true)}><Pencil size={15} /></IconButton>}
            </span>
            {editingDescription ? (
              <div className="inline-edit">
                <textarea autoFocus rows={4} maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    setEditingDescription(false);
                  }
                }} />
                <IconButton label="Salvar" onClick={saveDescription}><Check size={18} /></IconButton>
              </div>
            ) : (
              <p>{conversation.description || <span className="muted">{amAdmin ? "Descreva o objetivo, prazos e links importantes do grupo." : "Sem descrição."}</span>}</p>
            )}
          </section>
        )}

        {conversation.workTools && <section className="info-block">
          <span className="block-label">pendências</span>
          <div className="task-summary">
            <button onClick={onOpenTasks}><strong>{summary?.tasks?.open || 0}</strong><span>abertas</span></button>
            <button onClick={onOpenTasks}><strong>{summary?.tasks?.mine || 0}</strong><span>com você</span></button>
            <button className={summary?.tasks?.late ? "late" : ""} onClick={onOpenTasks}><strong>{summary?.tasks?.late || 0}</strong><span>atrasadas</span></button>
          </div>
        </section>}

        <DisappearingBlock token={token} conversation={conversation} canChange={!isGroup || amAdmin} run={run} />

        <section className="info-block">
          <span className="block-label">ferramentas de trabalho</span>
          <div className="setting-line">
            <span>Pendências, comissões e "sobre o projeto"</span>
            <Toggle
              label="Ferramentas de trabalho"
              on={Boolean(conversation.workTools)}
              disabled={isGroup && !amAdmin}
              onChange={() => run(() => api(`/api/conversations/${conversation.id}/work-tools`, { token, method: "PATCH", json: { enabled: !conversation.workTools } }))}
            />
          </div>
        </section>

        {isGroup && conversation.workTools && (
          <section className="info-block">
            <span className="block-label">comissões</span>
            <button className="action-row" onClick={onOpenCommissions}>
              <span className="action-icon"><Wallet size={20} /></span>
              {amAdmin ? "Lançar e acompanhar comissões" : "Ver minhas comissões"}
            </button>
          </section>
        )}

        {!isGroup && (
          <section className="info-block">
            <span className="block-label">recado</span>
            <p>{peer?.about || <span className="muted">Sem recado.</span>}</p>
          </section>
        )}

        <Library token={token} conversationId={conversation.id} onJump={onJump} onOpenGallery={onOpenGallery} />

        {isGroup && amAdmin && requests.length > 0 && (
          <section className="info-block">
            <span className="block-label">pedidos para entrar · {requests.length}</span>
            {requests.map((request) => (
              <div key={request.id} className="member-row">
                <Avatar src={request.user.avatarUrl} name={request.user.displayName} size={40} tint={request.user.id} />
                <span className="row-main"><strong className="ellipsis">{request.user.displayName}</strong><small>@{request.user.username}</small></span>
                <button className="btn small ghost" onClick={() => decide(request, false)}>Recusar</button>
                <button className="btn small primary" onClick={() => decide(request, true)}>Aprovar</button>
              </div>
            ))}
          </section>
        )}

        {isGroup && (
          <section className="info-block">
            <span className="block-label">{conversation.members.length} participantes</span>
            {amAdmin && (
              <button className="action-row" onClick={() => setAdding(true)}>
                <span className="action-icon"><UserPlus size={20} /></span>Adicionar participantes
              </button>
            )}
            {conversation.members.map((member) => (
              <div key={member.id} className="member-row">
                <Avatar src={member.avatarUrl} name={member.displayName} size={40} tint={member.id} online={presenceOf?.(member.id) || online.has(member.id)} />
                <span className="row-main">
                  <strong className="ellipsis">{member.id === me.id ? "Você" : member.displayName}</strong>
                  <small className="ellipsis">{member.about || `@${member.username}`}</small>
                </span>
                {member.groupRole === "admin" && <span className="role-tag">Admin</span>}
                {member.id !== me.id && (
                  <IconButton label="Opções do participante" className="tiny" onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setMemberMenu({ x: rect.right, y: rect.bottom, member });
                  }}><ChevronDown size={18} /></IconButton>
                )}
              </div>
            ))}
          </section>
        )}

        <section className="info-block danger-zone">
          {isGroup ? (
            <>
              <button className="action-row danger" onClick={() => setConfirm("leave")}><span className="action-icon"><LogOut size={20} /></span>Sair do grupo</button>
              {amAdmin && <button className="action-row danger" onClick={() => setConfirm("delete")}><span className="action-icon"><Trash2 size={20} /></span>Apagar grupo</button>}
            </>
          ) : null}
        </section>
      </div>

      {memberMenu && (
        <PopMenu x={memberMenu.x} y={memberMenu.y} onClose={() => setMemberMenu(null)}>
          <MenuItem icon={<MessageSquare size={17} />} onClick={() => { setMemberMenu(null); onOpenDirect(memberMenu.member.id); }}>
            Conversar com {memberMenu.member.displayName.split(" ")[0]}
          </MenuItem>
          {amAdmin && (
            <MenuItem icon={<ShieldCheck size={17} />} onClick={() => {
              const { member } = memberMenu;
              setMemberMenu(null);
              run(() => api(`/api/groups/${conversation.id}/members/${member.id}`, { token, method: "PATCH", json: { role: member.groupRole === "admin" ? "member" : "admin" } }));
            }}>
              {memberMenu.member.groupRole === "admin" ? "Remover como admin" : "Tornar admin"}
            </MenuItem>
          )}
          {amAdmin && (
            <MenuItem icon={<UserMinus size={17} />} danger onClick={() => {
              const { member } = memberMenu;
              setMemberMenu(null);
              setConfirm({ remove: member });
            }}>Remover do grupo</MenuItem>
          )}
        </PopMenu>
      )}

      {adding && (
        <AddMembersDialog
          users={available}
          online={online}
          onClose={() => setAdding(false)}
          onAdd={(ids) => run(async () => {
            await api(`/api/groups/${conversation.id}/members`, { token, method: "POST", json: { userIds: ids } });
            setAdding(false);
          })}
        />
      )}

      {confirm === "leave" && (
        <Dialog title={`Sair de “${conversation.title}”?`} onClose={() => setConfirm(null)} actions={<>
          <button className="btn ghost" onClick={() => setConfirm(null)}>Cancelar</button>
          <button className="btn danger" onClick={() => run(async () => {
            await api(`/api/groups/${conversation.id}/leave`, { token, method: "POST" });
            setConfirm(null);
            onLeft();
          }, "Você saiu do grupo.")}>Sair do grupo</button>
        </>}>
          <p>Você deixa de receber as mensagens deste grupo.{amAdmin && conversation.members.filter((member) => member.groupRole === "admin").length === 1 && conversation.members.length > 1 ? " Como você é o único admin, o participante mais antigo vira admin." : ""}</p>
        </Dialog>
      )}

      {confirm === "delete" && (
        <Dialog title={`Apagar “${conversation.title}”?`} onClose={() => setConfirm(null)} actions={<>
          <button className="btn ghost" onClick={() => setConfirm(null)}>Cancelar</button>
          <button className="btn danger" onClick={() => run(async () => {
            await api(`/api/groups/${conversation.id}`, { token, method: "DELETE" });
            setConfirm(null);
            onLeft();
          }, "Grupo apagado.")}>Apagar grupo</button>
        </>}>
          <p>Todas as mensagens e arquivos do grupo serão apagados para todos os participantes.</p>
        </Dialog>
      )}

      {confirm?.remove && (
        <Dialog title={`Remover ${confirm.remove.displayName}?`} onClose={() => setConfirm(null)} actions={<>
          <button className="btn ghost" onClick={() => setConfirm(null)}>Cancelar</button>
          <button className="btn danger" onClick={() => run(async () => {
            await api(`/api/groups/${conversation.id}/members/${confirm.remove.id}`, { token, method: "DELETE" });
            setConfirm(null);
          })}>Remover</button>
        </>}>
          <p>{confirm.remove.displayName} deixa de ver as novas mensagens do grupo.</p>
        </Dialog>
      )}
    </>
  );
}

function AddMembersDialog({ users, online, onClose, onAdd }) {
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const list = users.filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Dialog title="Adicionar participantes" onClose={onClose} className="wide" actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!selected.length || busy} onClick={async () => {
        setBusy(true);
        await onAdd(selected);
        setBusy(false);
      }}>{busy ? <Spinner /> : `Adicionar${selected.length ? ` (${selected.length})` : ""}`}</button>
    </>}>
      <label className="search-field">
        <Search size={17} />
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar nome" />
      </label>
      <div className="dialog-list">
        {list.length === 0 && <p className="list-empty">{users.length ? "Ninguém com esse nome." : "Todos já estão no grupo."}</p>}
        {list.map((user) => {
          const on = selected.includes(user.id);
          return (
            <button key={user.id} className={`contact-row ${on ? "selected" : ""}`} onClick={() => setSelected((current) => (on ? current.filter((id) => id !== user.id) : [...current, user.id]))}>
              <Avatar src={user.avatarUrl} name={user.displayName} size={40} tint={user.id} online={online.has(user.id)} />
              <span className="row-main"><strong className="ellipsis">{user.displayName}</strong><small>@{user.username}</small></span>
              <span className={`checkbox ${on ? "on" : ""}`}><Check size={14} /></span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

function Library({ token, conversationId, onJump, onOpenGallery }) {
  const [tab, setTab] = useState("media");
  const [state, setState] = useState({ items: null, next: null });
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setState({ items: null, next: null });
    api(`/api/conversations/${conversationId}/library?type=${tab}`, { token })
      .then((data) => setState(data))
      .catch(() => setState({ items: [], next: null }));
  }, [conversationId, tab, token]);

  async function more() {
    setLoadingMore(true);
    const data = await api(`/api/conversations/${conversationId}/library?type=${tab}&before=${encodeURIComponent(state.next)}`, { token }).catch(() => null);
    if (data) setState((current) => ({ items: [...current.items, ...data.items], next: data.next }));
    setLoadingMore(false);
  }

  const empty = { media: "Nenhuma foto ou vídeo.", docs: "Nenhum documento.", links: "Nenhum link." }[tab];
  return (
    <section className="info-block">
      <div className="library-head">
        <span className="block-label">arquivos e links</span>
        {onOpenGallery && <button className="library-all" onClick={onOpenGallery}>Ver tudo</button>}
      </div>
      <div className="library-tabs">
        {[["media", "Mídia"], ["docs", "Documentos"], ["links", "Links"]].map(([id, label]) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {!state.items && <div className="center-pad"><Spinner /></div>}
      {state.items?.length === 0 && <p className="library-empty">{empty}</p>}
      {tab === "media" && state.items?.length > 0 && (
        <div className="media-strip library-grid">
          {state.items.map((item) => (
            <button key={item.id} onClick={() => onJump(item.messageId)} title={`${item.senderName} · ${listDate(item.createdAt)}`}>
              {item.kind === "image"
                ? <img src={fileUrl(item, token)} alt="" loading="lazy" />
                : <video src={fileUrl(item, token)} preload="metadata" muted />}
            </button>
          ))}
        </div>
      )}
      {tab === "docs" && state.items?.map((item) => (
        <div key={item.id} className="library-doc">
          <span className="file-icon"><FileText size={20} /></span>
          <button className="row-main" onClick={() => onJump(item.messageId)}>
            <strong className="ellipsis">{item.originalName}</strong>
            <small>{fileSize(item.size)} · {item.senderName.split(" ")[0]} · {listDate(item.createdAt)}</small>
          </button>
          <a className="icon-btn tiny" href={fileUrl(item, token, true)} download={item.originalName} title="Baixar"><Download size={16} /></a>
        </div>
      ))}
      {tab === "links" && state.items?.map((item, index) => (
        <div key={`${item.messageId}-${index}`} className="library-link">
          <a href={item.url} target="_blank" rel="noreferrer noopener" className="ellipsis">{item.url.replace(/^https?:\/\//, "")}</a>
          <button onClick={() => onJump(item.messageId)}>{item.senderName.split(" ")[0]} · {listDate(item.createdAt)}</button>
        </div>
      ))}
      {state.next && (
        <button className="btn ghost small library-more" onClick={more} disabled={loadingMore}>{loadingMore ? <Spinner size={14} /> : "Carregar mais"}</button>
      )}
    </section>
  );
}
