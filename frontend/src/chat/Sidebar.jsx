import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDraft } from "../lib/draftSync.js";
import {
  Ban,
  Mic,
  Camera,
  Check,
  ChevronDown,
  FileText,
  Headphones,
  Image,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  Search,
  ListChecks,
  MessageCircleWarning,
  MessagesSquare,
  Plus,
  UserPlus,
  Users,
  UsersRound,
  Volume2,
  AudioLines,
  Sticker,
  Settings2,
  MicOff,
  MoreHorizontal,
  Video,
  X
} from "lucide-react";
import { api } from "../lib/api.js";
import { listDate } from "../lib/format.js";
import { nowStrip } from "../lib/nowStrip.js";
import { Avatar, Drawer, IconButton, MenuItem, PopMenu, Spinner } from "../ui/index.jsx";
import { BUCKET_LABELS, TaskItem, bucketTasks } from "./TasksPanel.jsx";
import { promptInstall, useInstall } from "../lib/install.js";
import { InstallSteps } from "./Settings.jsx";

const RAIL_ICONS = { all: MessagesSquare, unread: MessageCircleWarning, groups: Users, tasks: ListChecks, calls: AudioLines };

const FILTERS = [
  { id: "all", label: "conversas" },
  { id: "unread", label: "não lidas" },
  { id: "groups", label: "grupos" },
  { id: "tasks", label: "pendências" },
  { id: "calls", label: "chamadas" }
];

export default function Sidebar(props) {
  const { me, conversations, typing, activeId, online, onOpen, onPin, onSettings } = props;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(() => {
    const view = new URLSearchParams(window.location.search).get("view");
    return ["tasks", "calls", "groups", "unread"].includes(view) ? view : "all";
  });
  const [panel, setPanel] = useState(null);
  const [itemMenu, setItemMenu] = useState(null);
  const [newMenu, setNewMenu] = useState(null);
  const [statusMenu, setStatusMenu] = useState(null);
  const [searching, setSearching] = useState(false);
  const usesWorkTools = conversations.some((conversation) => conversation.workTools);
  const searchRef = useRef(null);

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return conversations
      .filter((conversation) => conversation.type === "group" || conversation.lastMessage || conversation.id === activeId)
      .filter((conversation) => (filter === "unread" ? conversation.unread > 0 : filter === "groups" ? conversation.type === "group" : true))
      .filter((conversation) => !normalized || `${conversation.title || ""} ${conversation.lastMessage?.content || ""}`.toLowerCase().includes(normalized))
      .sort((a, b) => {
        if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
        if (a.pinnedAt && b.pinnedAt) return b.pinnedAt.localeCompare(a.pinnedAt);
        return (b.updatedAt || "").localeCompare(a.updatedAt || "");
      });
  }, [conversations, query, filter, activeId]);

  // Pessoas que batem com a busca e ainda não aparecem na lista.
  const contactMatches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];
    const listed = new Set(visible.filter((item) => item.type === "direct").map((item) => item.peer?.id));
    return props.users.filter((user) => user.id !== me.id && !listed.has(user.id) && `${user.displayName} ${user.username}`.toLowerCase().includes(normalized));
  }, [props.users, query, visible, me.id]);

  const unreadTotal = conversations.filter((conversation) => conversation.unread > 0).length;
  const [messageHits, setMessageHits] = useState([]);

  // Busca em todas as conversas (mensagens e nomes de arquivos).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setMessageHits([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(q)}`, { token: props.token }).then((data) => setMessageHits(data.results)).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [query, props.token]);
  const myTasksTotal = conversations.reduce((sum, conversation) => sum + (conversation.tasks?.mine || 0), 0);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setPanel("new");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);

  const current = FILTERS.find((item) => item.id === filter);
  const badges = {
    all: unreadTotal,
    unread: conversations.reduce((sum, conversation) => sum + (conversation.unread || 0), 0),
    groups: conversations.filter((conversation) => conversation.type === "group" && conversation.unread > 0).length,
    tasks: myTasksTotal,
    calls: (props.channels || []).filter((channel) => props.voiceRooms?.[channel.id]?.participants.length).length
  };

  return (
    <aside className="sidebar">
      <nav className="rail" aria-label="Seções">
        <div className="rail-items">
          {FILTERS.filter((item) => item.id !== "tasks" || usesWorkTools).map((item) => {
            const Icon = RAIL_ICONS[item.id];
            return (
              <button
                key={item.id}
                className={`rail-item ${filter === item.id ? "on" : ""} ${item.id === "unread" || item.id === "tasks" ? "rail-desktop-only" : ""}`}
                aria-current={filter === item.id}
                onClick={() => {
                  setFilter(item.id);
                  setSearching(false);
                  setQuery("");
                }}
              >
                <span className="rail-icon">
                  <Icon size={21} />
                  {badges[item.id] > 0 && <em className="rail-badge">{badges[item.id] > 99 ? "99+" : badges[item.id]}</em>}
                </span>
                <span className="rail-label">{item.label}</span>
              </button>
            );
          })}
        </div>
        <button className="rail-item rail-me" onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setStatusMenu({ x: rect.right + 6, y: rect.bottom });
        }} title="Status e configurações">
          <Avatar src={me.avatarUrl} name={me.displayName} size={34} tint={me.id} online={props.meStatus?.status || "available"} />
          <span className="rail-label">ajustes</span>
        </button>
      </nav>

      <div className="list-pane">
        <header className="list-head">
          <h1 key={filter}>{current.label}</h1>
          <IconButton label="Pesquisar" className={searching ? "on" : ""} onClick={() => {
            if (searching) setQuery("");
            setSearching(!searching);
          }}>{searching ? <X size={20} /> : <Search size={20} />}</IconButton>
          <IconButton label={filter === "calls" ? "Novo canal de voz" : "Novo"} className="new-btn" onClick={(event) => {
            if (filter === "calls") return setPanel("channel");
            const rect = event.currentTarget.getBoundingClientRect();
            setNewMenu({ x: rect.right, y: rect.bottom + 4 });
          }}><Plus size={22} /></IconButton>
        </header>

        {(filter === "all" || filter === "unread") && !searching && (
          <div className="list-chips" role="tablist" aria-label="Filtro">
            <button role="tab" aria-selected={filter === "all"} className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>Todas</button>
            <button role="tab" aria-selected={filter === "unread"} className={filter === "unread" ? "on" : ""} onClick={() => setFilter("unread")}>
              Não lidas{badges.unread > 0 ? ` (${badges.unread})` : ""}
            </button>
          </div>
        )}

        {searching && (
          <div className="side-search">
            <label className="search-field">
              <Search size={17} />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setQuery("");
                    setSearching(false);
                  }
                }}
                placeholder="nome ou mensagem"
              />
            </label>
          </div>
        )}

      {filter === "calls" ? (
        <ChannelList token={props.token} me={me} channels={props.channels || []} voice={props.voice} toast={props.toast} onNew={() => setPanel("channel")} />
      ) : filter === "tasks" && !searching ? (
        <MyTasks token={props.token} me={me} version={props.tasksVersion} onOpen={props.onOpenTasks} toast={props.toast} />
      ) : (
      <div className="chat-list" key={`${filter}-${searching}`}>
        {filter === "all" && !searching && <NowStrip {...props} />}
        {visible.map((conversation, index) => (
          <ChatRow
            key={conversation.id}
            index={index}
            conversation={conversation}
            me={me}
            active={conversation.id === activeId}
            typing={typing[conversation.id]}
            online={conversation.peer && (props.presenceOf?.(conversation.peer.id) || online.has(conversation.peer.id))}
            inCall={props.voiceRooms?.[conversation.id]?.participants.length || 0}
            onOpen={() => onOpen(conversation.id)}
            onMenu={(x, y) => setItemMenu({ x, y, conversation })}
          />
        ))}
        {contactMatches.length > 0 && (
          <>
            <p className="list-heading">contatos</p>
            {contactMatches.map((user) => (
              <ContactRow key={user.id} user={user} online={props.presenceOf?.(user.id) || online.has(user.id)} onClick={() => { setQuery(""); setSearching(false); props.onOpenDirect(user.id); }} />
            ))}
          </>
        )}
        {messageHits.length > 0 && (
          <>
            <p className="list-heading">mensagens</p>
            {messageHits.map((hit) => (
              <button key={hit.id} className="search-hit global" onClick={() => {
                props.onOpenMessage(hit.conversationId, hit.id);
              }}>
                <span className="hit-top">
                  <strong className="ellipsis">{hit.conversationTitle || "Conversa"}</strong>
                  <small>{listDate(hit.createdAt)}</small>
                </span>
                <span className="ellipsis-2">
                  {hit.senderId === me.id ? "Você: " : hit.conversationType === "group" ? `${hit.senderName.split(" ")[0]}: ` : ""}
                  <HighlightText text={hit.content} query={query.trim()} />
                </span>
              </button>
            ))}
          </>
        )}
        {visible.length === 0 && contactMatches.length === 0 && messageHits.length === 0 && (
          <div className="list-empty">
            {query ? (
              <p>Nada encontrado para “{query}”.</p>
            ) : filter === "unread" ? (
              <p>Nenhuma mensagem esperando por você.</p>
            ) : filter === "groups" ? (
              <>
                <p>Você ainda não está em nenhum grupo.</p>
                <button className="btn ghost" onClick={() => setPanel("group")}>Criar grupo</button>
              </>
            ) : (
              <>
                <p>Nenhuma conversa ainda.</p>
                <button className="btn primary" onClick={() => setPanel("new")}>Começar uma conversa</button>
              </>
            )}
          </div>
        )}
      </div>
      )}

        <InstallBanner />
        {props.dock}
      </div>

      {statusMenu && (
        <StatusMenu
          x={statusMenu.x}
          y={statusMenu.y}
          token={props.token}
          me={props.meStatus || me}
          toast={props.toast}
          onClose={() => setStatusMenu(null)}
          onTasks={usesWorkTools ? () => {
            setStatusMenu(null);
            setFilter("tasks");
          } : null}
          onSettings={() => {
            setStatusMenu(null);
            onSettings();
          }}
        />
      )}

      {newMenu && (
        <PopMenu x={newMenu.x} y={newMenu.y} onClose={() => setNewMenu(null)}>
          <MenuItem icon={<MessageSquarePlus size={17} />} onClick={() => { setNewMenu(null); setPanel("new"); }}>Nova conversa</MenuItem>
          <MenuItem icon={<Users size={17} />} onClick={() => { setNewMenu(null); setPanel("group"); }}>Novo grupo</MenuItem>
          <MenuItem icon={<UsersRound size={17} />} onClick={() => { setNewMenu(null); setPanel("discover"); }}>Entrar em um grupo</MenuItem>
        </PopMenu>
      )}

      {itemMenu && (
        <PopMenu x={itemMenu.x} y={itemMenu.y} onClose={() => setItemMenu(null)}>
          <MenuItem
            icon={itemMenu.conversation.pinnedAt ? <PinOff size={17} /> : <Pin size={17} />}
            onClick={() => { onPin(itemMenu.conversation); setItemMenu(null); }}
          >
            {itemMenu.conversation.pinnedAt ? "Desafixar conversa" : "Fixar conversa"}
          </MenuItem>
        </PopMenu>
      )}

      {panel === "new" && <NewChatPanel {...props} onClose={() => setPanel(null)} onGroup={() => setPanel("group")} onDiscover={() => setPanel("discover")} />}
      {panel === "group" && <NewGroupPanel {...props} onClose={() => setPanel(null)} />}
      {panel === "channel" && <NewChannelPanel {...props} onClose={() => setPanel(null)} />}
      {panel === "discover" && <DiscoverPanel {...props} onClose={() => setPanel(null)} />}
    </aside>
  );
}

/* Faixa "Agora": carinhas de quem está em chamada, jogando ou online. */
function NowStrip({ users = [], me, online, voiceRooms, games = [], conversations, onOpen, onOpenDirect, voice }) {
  const items = useMemo(() => nowStrip({ users, meId: me.id, online, rooms: voiceRooms || {}, games }), [users, me.id, online, voiceRooms, games]);
  if (items.length === 0) return null;
  function open(item) {
    if (item.kind === "call") {
      if (conversations.some((conversation) => conversation.id === item.roomId)) return onOpen(item.roomId);
      return voice?.join(item.roomId);
    }
    onOpenDirect(item.user.id);
  }
  return (
    <div className="now-strip" role="list" aria-label={`Online: ${items.length}`}>
      <span className="now-label"><i aria-hidden="true" />online <b>{items.length}</b></span>
      <div className="now-scroll">
        {items.map((item) => (
          <button key={item.user.id} role="listitem" className={`now-person is-${item.kind}`} onClick={() => open(item)} title={`${item.user.displayName} · ${item.label}`}>
            <span className="now-face">
              <Avatar src={item.user.avatarUrl} name={item.user.displayName} size={34} tint={item.user.id} />
              <i className="now-badge" aria-hidden="true">{item.kind === "call" ? "🔊" : item.kind === "game" ? "🎮" : ""}</i>
            </span>
            <span className="now-name ellipsis">{item.user.displayName.split(" ")[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Sem marquinhas: "Você:" na prévia, ou "Visto ·" quando já leram.
function Ticks({ status }) {
  if (status === "read") return <span className="preview-author preview-seen">Visto ·</span>;
  return <span className="preview-author">Você:</span>;
}

const KIND_ICONS = { image: Image, video: Video, audio: Headphones, file: FileText };

export function Preview({ message, mine, group }) {
  if (!message) return <span className="muted">Sem mensagens</span>;
  if (message.deleted) {
    return <span className="muted deleted-line"><Ban size={14} /> {mine ? "Você apagou esta mensagem" : "Esta mensagem foi apagada"}</span>;
  }
  if (message.kind === "system" || message.kind === "task" || message.kind === "call") {
    return <span className="ellipsis">{mine ? "Você" : message.senderName.split(" ")[0]} {message.content}</span>;
  }
  if (message.kind === "poll") {
    return (
      <span className="preview-line">
        {mine && <Ticks status={message.status} />}
        {!mine && group && <span className="preview-author">{message.senderName.split(" ")[0]}:</span>}
        <span className="ellipsis">📊 {message.content}</span>
      </span>
    );
  }
  if (message.kind === "sticker") {
    return (
      <span className="preview-line">
        {mine && <Ticks status={message.status} />}
        {!mine && group && <span className="preview-author">{message.senderName.split(" ")[0]}:</span>}
        <Sticker size={14} className="preview-kind" />
        <span className="ellipsis">Figurinha</span>
      </span>
    );
  }
  const KindIcon = message.attachmentKind ? KIND_ICONS[message.attachmentKind] : null;
  const fallback = { image: "Foto", video: "Vídeo", audio: "Mensagem de voz", file: message.fileName || "Documento" }[message.attachmentKind];
  return (
    <span className="preview-line">
      {mine && <Ticks status={message.status} />}
      {!mine && group && <span className="preview-author">{message.senderName.split(" ")[0]}:</span>}
      {KindIcon && <KindIcon size={14} className="preview-kind" />}
      <span className="ellipsis">{message.content || fallback}</span>
    </span>
  );
}

function ChatRow({ index, conversation, me, active, typing, online, inCall, onOpen, onMenu }) {
  const typers = Object.values(typing || {});
  const last = conversation.lastMessage;
  const draft = useDraft(conversation.id).trim();
  return (
    <div
      className={`chat-row ${active ? "active" : ""} ${conversation.unread ? "unread" : ""}`}
      style={{ "--i": Math.min(index, 12) }}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => event.key === "Enter" && onOpen()}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event.clientX, event.clientY);
      }}
    >
      <span className="row-avatar">
        <Avatar src={conversation.avatarUrl} name={conversation.title} size={50} online={online} square tint={conversation.peer?.id || conversation.id} />
        {typers.some((item) => item.recording) && <span className="rec-badge" title="Gravando áudio"><Mic size={13} /></span>}
      </span>
      <div className="row-main">
        <div className="row-top">
          <strong className="ellipsis">{conversation.title || "Grupo"}</strong>
          <time>{listDate(last?.createdAt || conversation.updatedAt)}</time>
        </div>
        <div className="row-bottom">
          {typers.length > 0 ? (
            <span className={`typing-line ${typers[0].recording ? "is-recording" : ""}`}>
              {typers[0].recording && <Mic size={13} className="typing-mic" />}
              {conversation.type === "group" ? `${typers[0].name.split(" ")[0]} está ` : ""}
              {typers[0].recording ? "gravando áudio…" : "digitando…"}
            </span>
          ) : draft && !active ? (
            <span className="preview-line draft-line"><span className="preview-author">Rascunho:</span><span className="ellipsis">{draft}</span></span>
          ) : (
            <Preview message={last} mine={last?.senderId === me.id} group={conversation.type === "group"} />
          )}
          <span className="row-badges">
            {inCall > 0 && <span className="row-call" title={`${inCall} na chamada`}><Volume2 size={14} />{inCall}</span>}
            {conversation.pinnedAt && <Pin size={14} className="pin-icon" />}
            {conversation.mentions > 0 && <em className="badge mention-badge" title="Mencionaram você">@</em>}
            {conversation.unread > 0 && <em className="badge">{conversation.unread > 99 ? "99+" : conversation.unread}</em>}
            <button
              className="row-chevron"
              aria-label="Opções da conversa"
              onClick={(event) => {
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu(rect.left, rect.bottom + 4);
              }}
            >
              <ChevronDown size={18} />
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

function ContactRow({ user, online, onClick, right, selected }) {
  return (
    <button className={`contact-row ${selected ? "selected" : ""}`} onClick={onClick}>
      <Avatar src={user.avatarUrl} name={user.displayName} size={44} online={online} square tint={user.id} />
      <span className="row-main">
        <strong className="ellipsis">{user.displayName}</strong>
        <small className="ellipsis">{user.about || `@${user.username}`}</small>
      </span>
      {right}
    </button>
  );
}

function groupByInitial(users) {
  const groups = new Map();
  users.forEach((user) => {
    const letter = user.displayName.trim().charAt(0).toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, "") || "#";
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(user);
  });
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function NewChatPanel({ users, me, online, onOpenDirect, onClose, onGroup, onDiscover }) {
  const [query, setQuery] = useState("");
  const list = users.filter((user) => user.id !== me.id && `${user.displayName} ${user.username}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Drawer title="Nova conversa" onClose={onClose}>
      <div className="drawer-search">
        <label className="search-field">
          <Search size={17} />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar nome ou usuário" />
        </label>
      </div>
      {!query && (
        <>
          <button className="action-row" onClick={onGroup}><span className="action-icon"><Users size={20} /></span>Novo grupo</button>
          <button className="action-row" onClick={onDiscover}><span className="action-icon"><UsersRound size={20} /></span>Entrar em um grupo</button>
        </>
      )}
      {groupByInitial(list).map(([letter, group]) => (
        <section key={letter}>
          <p className="list-heading">{letter}</p>
          {group.map((user) => (
            <ContactRow key={user.id} user={user} online={online.has(user.id)} onClick={() => { onOpenDirect(user.id); onClose(); }} />
          ))}
        </section>
      ))}
      {list.length === 0 && <p className="list-empty">Ninguém com esse nome.</p>}
    </Drawer>
  );
}

function NewGroupPanel({ token, users, me, online, onGroupCreated, onClose, toast }) {
  const [step, setStep] = useState(1);
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const candidates = users.filter((user) => user.id !== me.id && `${user.displayName} ${user.username}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selectedUsers = users.filter((user) => selected.includes(user.id));

  function toggle(id) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      let avatarUrl = null;
      if (photo) {
        const body = new FormData();
        body.append("avatar", photo.file);
        avatarUrl = (await api("/api/avatars", { token, method: "POST", body })).avatarUrl;
      }
      const data = await api("/api/conversations", { token, method: "POST", json: { type: "group", title, avatarUrl, memberIds: selected } });
      onClose();
      onGroupCreated(data.conversation);
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  if (step === 1) {
    return (
      <Drawer title="Adicionar participantes" onClose={onClose}>
        {selectedUsers.length > 0 && (
          <div className="selected-chips">
            {selectedUsers.map((user) => (
              <button key={user.id} className="person-chip" onClick={() => toggle(user.id)}>
                <Avatar src={user.avatarUrl} name={user.displayName} size={24} tint={user.id} />
                {user.displayName.split(" ")[0]}
                <X size={14} />
              </button>
            ))}
          </div>
        )}
        <div className="drawer-search">
          <label className="search-field">
            <Search size={17} />
            <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar nome" />
          </label>
        </div>
        {candidates.map((user) => (
          <ContactRow
            key={user.id}
            user={user}
            online={online.has(user.id)}
            selected={selected.includes(user.id)}
            onClick={() => toggle(user.id)}
            right={<span className={`checkbox ${selected.includes(user.id) ? "on" : ""}`}><Check size={14} /></span>}
          />
        ))}
        {candidates.length === 0 && <p className="list-empty">Ninguém com esse nome.</p>}
        <div className="drawer-fab">
          <button className="fab" aria-label="Avançar" disabled={selected.length === 0} onClick={() => setStep(2)}>
            <ArrowRight />
          </button>
        </div>
      </Drawer>
    );
  }

  return (
    <Drawer title="Novo grupo" onClose={() => setStep(1)}>
      <div className="group-setup">
        <PhotoPicker url={photo?.url} name={title || "Grupo"} onPick={setPhoto} />
        <label className="field underline">
          <span>Nome do grupo</span>
          <input autoFocus maxLength={60} value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => event.key === "Enter" && create()} />
        </label>
        <p className="hint">{selected.length} {selected.length === 1 ? "participante" : "participantes"} além de você.</p>
      </div>
      <div className="drawer-fab">
        <button className="fab" aria-label="Criar grupo" disabled={!title.trim() || busy} onClick={create}>
          {busy ? <Spinner /> : <Check />}
        </button>
      </div>
    </Drawer>
  );
}

function ArrowRight() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function PhotoPicker({ url, name, tint, onPick, disabled }) {
  const inputRef = useRef(null);
  return (
    <button type="button" className="photo-picker" disabled={disabled} onClick={() => inputRef.current?.click()}>
      <Avatar src={url} name={name} size={132} square tint={tint} />
      {!disabled && (
        <span className="photo-overlay">
          <Camera size={22} />
          {url ? "Trocar foto" : "Adicionar foto"}
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick({ file, url: URL.createObjectURL(file) });
          event.target.value = "";
        }}
      />
    </button>
  );
}

function DiscoverPanel({ token, onClose, toast }) {
  const [groups, setGroups] = useState(null);

  useEffect(() => {
    api("/api/groups/discover", { token }).then((data) => setGroups(data.groups)).catch((error) => toast(error.message, "error"));
  }, [token]);

  async function toggleRequest(group) {
    const pending = group.requestStatus === "pending";
    try {
      await api(`/api/groups/${group.id}/join-requests`, { token, method: pending ? "DELETE" : "POST" });
      setGroups((current) => current.map((item) => (item.id === group.id ? { ...item, requestStatus: pending ? null : "pending" } : item)));
      toast(pending ? "Pedido cancelado." : "Pedido enviado. Um admin do grupo precisa aprovar.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <Drawer title="Entrar em um grupo" onClose={onClose}>
      {!groups && <div className="center-pad"><Spinner /></div>}
      {groups?.length === 0 && <p className="list-empty">Não há outros grupos no momento.</p>}
      {groups?.map((group) => (
        <div key={group.id} className="contact-row static">
          <Avatar src={group.avatarUrl} name={group.title} size={44} square tint={group.id} />
          <span className="row-main">
            <strong className="ellipsis">{group.title}</strong>
            <small>{group.memberCount} {group.memberCount === 1 ? "participante" : "participantes"}</small>
          </span>
          <button className={`btn small ${group.requestStatus === "pending" ? "ghost" : "primary"}`} onClick={() => toggleRequest(group)}>
            {group.requestStatus === "pending" ? "Cancelar pedido" : <><UserPlus size={15} /> Pedir para entrar</>}
          </button>
        </div>
      ))}
    </Drawer>
  );
}

function MyTasks({ token, me, version, onOpen, toast }) {
  const [tasks, setTasks] = useState(null);

  useEffect(() => {
    api("/api/tasks/mine", { token }).then((data) => setTasks(data.tasks)).catch((error) => toast(error.message, "error"));
  }, [token, version]);

  async function toggle(task) {
    const status = task.status === "done" ? "todo" : "done";
    setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status } : item)));
    await api(`/api/tasks/${task.id}`, { token, method: "PATCH", json: { status } }).catch((error) => toast(error.message, "error"));
  }

  if (!tasks) return <div className="chat-list"><div className="center-pad"><Spinner /></div></div>;
  const buckets = bucketTasks(tasks);
  let index = 0;
  return (
    <div className="chat-list">
      {tasks.length === 0 && (
        <div className="list-empty">
          <p>Nada atribuído a você. Quando alguém passar uma pendência para você, ela aparece aqui.</p>
        </div>
      )}
      {BUCKET_LABELS.map(([key, label, tone]) => buckets[key].length > 0 && (
        <section key={key}>
          <p className={`task-group-label ${tone}`}>{label} · {buckets[key].length}</p>
          {buckets[key].map((task) => (
            <TaskItem key={task.id} index={index++} task={task} meId={me.id} showWhere onToggle={toggle} onOpen={() => onOpen(task.conversationId)} />
          ))}
        </section>
      ))}
    </div>
  );
}

function ChannelList({ token, me, channels, voice, toast, onNew }) {
  const [menu, setMenu] = useState(null);
  const [renaming, setRenaming] = useState(null);

  async function rename(channel, title) {
    try {
      await api(`/api/channels/${channel.id}`, { token, method: "PATCH", json: { title } });
      setRenaming(null);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function remove(channel) {
    if (voice.call?.conversationId === channel.id) voice.leave();
    try {
      await api(`/api/channels/${channel.id}`, { token, method: "DELETE" });
      toast("Canal apagado.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <div className="chat-list channel-list">
      {channels.length === 0 && (
        <div className="list-empty">
          <p>Canais de voz são salas abertas para todos: entra quem quiser, sem precisar ligar.</p>
          <button className="btn primary" onClick={onNew}>Criar canal de voz</button>
        </div>
      )}
      {channels.map((channel, index) => {
        const room = voice.rooms[channel.id];
        const inside = voice.call?.conversationId === channel.id;
        const canManage = channel.createdBy === me.id || me.role === "admin";
        return (
          <div key={channel.id} className={`channel ${inside ? "inside" : ""}`} style={{ "--i": Math.min(index, 12) }}>
            <div className="channel-head">
              <button className="channel-name" onClick={() => voice.join(channel.id)} title={inside ? "Abrir a janela da chamada" : "Entrar no canal"}>
                <Volume2 size={18} />
                {renaming === channel.id ? (
                  <input
                    autoFocus
                    defaultValue={channel.title}
                    maxLength={40}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") rename(channel, event.currentTarget.value);
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setRenaming(null);
                      }
                    }}
                    onBlur={(event) => rename(channel, event.currentTarget.value)}
                  />
                ) : <strong className="ellipsis">{channel.title}</strong>}
                {room?.participants.length > 0 && <span className="channel-count">{room.participants.length}</span>}
              </button>
              {!inside && <button className="channel-join" onClick={() => voice.join(channel.id)}>entrar</button>}
              {canManage && (
                <IconButton label="Opções do canal" className="tiny" onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setMenu({ x: rect.right, y: rect.bottom + 4, channel });
                }}><MoreHorizontal size={16} /></IconButton>
              )}
            </div>
            {room?.participants.length > 0 && (
              <div className="channel-people">
                {room.participants.map((participant) => {
                  const speaking = inside && (participant.user.id === me.id ? voice.call.speaking.has("self") : voice.call.speaking.has(participant.socketId));
                  return (
                    <div key={participant.socketId} className={`channel-person ${speaking ? "speaking" : ""}`}>
                      <Avatar src={participant.user.avatarUrl} name={participant.user.displayName} size={24} tint={participant.user.id} />
                      <span className="ellipsis">{participant.user.id === me.id ? "Você" : participant.user.displayName}</span>
                      {participant.sharing && <em className="live-tag">AO VIVO</em>}
                      {participant.muted && <MicOff size={13} className="muted-icon" />}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {menu && (
        <PopMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem icon={<Pencil size={17} />} onClick={() => { setRenaming(menu.channel.id); setMenu(null); }}>Renomear</MenuItem>
          <MenuItem icon={<X size={17} />} danger onClick={() => { remove(menu.channel); setMenu(null); }}>Apagar canal</MenuItem>
        </PopMenu>
      )}
    </div>
  );
}

function NewChannelPanel({ token, onClose, toast }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await api("/api/channels", { token, method: "POST", json: { title } });
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }
  return (
    <Drawer title="Novo canal de voz" onClose={onClose}>
      <div className="group-setup">
        <label className="field underline">
          <span>Nome do canal</span>
          <input autoFocus maxLength={40} value={title} placeholder="Ex.: Reunião diária" onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => event.key === "Enter" && create()} />
        </label>
        <p className="hint">Todas as contas veem o canal e podem entrar quando quiserem. Não tem mensagens: é só voz e tela.</p>
      </div>
      <div className="drawer-fab">
        <button className="fab" aria-label="Criar canal" disabled={!title.trim() || busy} onClick={create}>{busy ? <Spinner /> : <Check />}</button>
      </div>
    </Drawer>
  );
}

function InstallBanner() {
  const state = useInstall();
  const [dismissed, setDismissed] = useState(() => Boolean(localStorage.getItem("vychat_install_dismissed")));
  const [showSteps, setShowSteps] = useState(false);
  const mobile = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
  if (dismissed || !mobile || state === "installed" || state === "manual") return null;
  const close = () => {
    localStorage.setItem("vychat_install_dismissed", "1");
    setDismissed(true);
  };
  return (
    <div className="install-banner">
      <div className="install-banner-top">
        <img src="/icons/icon-192.png" alt="" />
        <span>
          <strong>Instale o VyChat</strong>
          <small>Ícone na tela inicial, tela cheia e notificações.</small>
        </span>
        <IconButton label="Fechar" className="tiny" onClick={close}><X size={16} /></IconButton>
      </div>
      {state === "prompt" && <button className="btn primary block" onClick={() => promptInstall().then((ok) => ok && close())}>Instalar</button>}
      {state === "ios" && (showSteps ? <InstallSteps /> : <button className="btn primary block" onClick={() => setShowSteps(true)}>Como instalar no iPhone</button>)}
    </div>
  );
}

function HighlightText({ text, query }) {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0 || !query) return text;
  const start = Math.max(0, index - 40);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, index)}
      <mark>{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

const STATUS_OPTIONS = [
  ["available", "Disponível"],
  ["away", "Ausente"],
  ["busy", "Ocupado"]
];

function StatusMenu({ x, y, token, me, toast, onClose, onSettings, onTasks }) {
  const [text, setText] = useState(me.statusText || "");

  async function save(status, minutes) {
    try {
      await api("/api/me/status", { token, method: "PATCH", json: { status, text, minutes } });
      onClose();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const current = me.status || "available";
  return (
    <PopMenu x={x} y={y} onClose={onClose} className="status-menu">
      <div className="status-head">
        <Avatar src={me.avatarUrl} name={me.displayName} size={40} tint={me.id} online={current} />
        <span className="row-main">
          <strong className="ellipsis">{me.displayName}</strong>
          <small>@{me.username}</small>
        </span>
      </div>
      <input
        className="status-input"
        value={text}
        maxLength={80}
        placeholder="Como você está?"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && save(current === "dnd" ? "dnd" : current)}
      />
      {STATUS_OPTIONS.map(([id, label]) => (
        <MenuItem key={id} icon={<i className={`status-dot p-${id}`} />} onClick={() => save(id)}>
          {label}{current === id && <Check size={15} className="status-check" />}
        </MenuItem>
      ))}
      <div className="menu-sep" />
      <p className="status-sub">Não perturbe (sem sons e notificações)</p>
      {[[60, "Por 1 hora"], [480, "Por 8 horas"], [0, "Até eu mudar"]].map(([minutes, label]) => (
        <MenuItem key={label} icon={<i className="status-dot p-dnd" />} onClick={() => save("dnd", minutes)}>
          {label}{current === "dnd" && !minutes && !me.dndUntil && <Check size={15} className="status-check" />}
        </MenuItem>
      ))}
      {current === "dnd" && me.dndUntil && <p className="status-sub">Até {new Date(me.dndUntil).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>}
      <div className="menu-sep" />
      {onTasks && <MenuItem className="menu-mobile-only" icon={<ListChecks size={17} />} onClick={onTasks}>Minhas pendências</MenuItem>}
      <MenuItem icon={<Settings2 size={17} />} onClick={onSettings}>Configurações</MenuItem>
    </PopMenu>
  );
}
