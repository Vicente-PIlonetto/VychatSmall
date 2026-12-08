import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  EllipsisVertical,
  Info,
  ListChecks,
  PanelLeftClose,
  PanelLeftOpen,
  Smile,
  Forward,
  Sticker as StickerIcon,
  Wallet,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Reply,
  Search,
  Trash2,
  X
} from "lucide-react";
import { api, fileUrl } from "../lib/api.js";
import { dayLabel, DELETE_FOR_ALL_WINDOW_MS, EDIT_WINDOW_MS, formatTime, lastSeenLabel, nameColor, sameDay } from "../lib/format.js";
import { Avatar, Dialog, IconButton, MenuItem, PopMenu, Spinner } from "../ui/index.jsx";
import { AlarmClock, Check, Gamepad2, Images, MessageSquareText, Mic, Paperclip, Timer } from "lucide-react";
import { LaterChip, LaterDialog, LaterList, useLater } from "./Later.jsx";
import Message, { receiptFor } from "./Message.jsx";
import { seenLine } from "../lib/receipts.js";
import EmojiPicker from "../ui/EmojiPicker.jsx";
import ZoomImage from "../ui/ZoomImage.jsx";
import { createSticker, saveSticker } from "../lib/sticker.js";
import { statusLine } from "../lib/status.js";
import Composer from "./Composer.jsx";
import { CallButton } from "./Voice.jsx";

const GROUP_WINDOW_MS = 5 * 60 * 1000;

function greeting(name, date = new Date()) {
  const hour = date.getHours();
  const part = hour < 5 ? "boa madrugada" : hour < 12 ? "bom dia" : hour < 18 ? "boa tarde" : "boa noite";
  return `${part}, ${(name || "").split(" ")[0].toLowerCase()}`;
}

const HOME_MODES = {
  game: { title: "bora jogar? em qual conversa", hint: "O convite com horário e vagas vai para a conversa escolhida." },
  call: { title: "chamar quem?", hint: "A chamada começa na conversa escolhida e todo mundo dela é avisado." }
};

/* Tela inicial: saudação, atalhos e as conversas recentes, no lugar do logo parado. */
export function EmptyChat({ loading, me, conversations = [], online, onOpen, onGame, onCall, onOpenMessage }) {
  const [mode, setMode] = useState(null);
  if (loading || !me) return <section className="chat empty-chat"><Spinner size={28} /></section>;
  const recent = [...conversations]
    .filter((conversation) => conversation.lastMessage || conversation.type === "group")
    .sort((a, b) => (b.lastMessage?.createdAt || b.createdAt || "").localeCompare(a.lastMessage?.createdAt || a.createdAt || ""))
    .slice(0, 6);
  const unread = conversations.reduce((sum, conversation) => sum + (conversation.unread || 0), 0);
  function pick(conversation) {
    if (mode === "game") onGame(conversation.id);
    else if (mode === "call") onCall(conversation.id);
    else onOpen(conversation.id);
    setMode(null);
  }
  return (
    <section className="chat empty-chat home">
      <div className="home-inner">
        <header className="home-head">
          <h2>{greeting(me.displayName)}</h2>
          <p>{unread ? `${unread} ${unread === 1 ? "mensagem nova" : "mensagens novas"} esperando.` : "Tudo em dia por aqui."}</p>
        </header>
        <div className="home-actions">
          <button className={`home-action is-game ${mode === "game" ? "on" : ""}`} onClick={() => setMode(mode === "game" ? null : "game")}>
            <span className="home-action-icon"><Gamepad2 size={22} /></span>
            <span><strong>Bora jogar?</strong><small>marca horário e chama a galera</small></span>
          </button>
          <button className={`home-action is-call ${mode === "call" ? "on" : ""}`} onClick={() => setMode(mode === "call" ? null : "call")}>
            <span className="home-action-icon"><Phone size={22} /></span>
            <span><strong>Chamada rápida</strong><small>entra numa chamada agora</small></span>
          </button>
        </div>
        <div className="home-recent">
          <div className="home-recent-head">
            <h3>{mode ? HOME_MODES[mode].title : "recentes"}</h3>
            {mode && <button className="btn ghost small" onClick={() => setMode(null)}>Cancelar</button>}
          </div>
          {mode && <p className="home-hint">{HOME_MODES[mode].hint}</p>}
          <div className={`home-grid ${mode ? "picking" : ""}`}>
            {recent.map((conversation) => {
              const id = conversation.peer?.id || conversation.id;
              return (
                <button key={conversation.id} className="home-tile" style={{ "--tile": nameColor(id) }} onClick={() => pick(conversation)}>
                  <Avatar src={conversation.avatarUrl} name={conversation.title} size={40} tint={id} online={conversation.peer && online?.has(conversation.peer.id)} />
                  <span className="home-tile-text">
                    <strong className="ellipsis">{conversation.title}</strong>
                    <small className="ellipsis">{conversation.lastMessage ? (conversation.lastMessage.content || "Mídia") : "grupo"}</small>
                  </span>
                  {conversation.unread > 0 && <em className="home-unread">{conversation.unread}</em>}
                </button>
              );
            })}
          </div>
        </div>
        {!mode && <LaterList conversations={conversations} meId={me.id} onOpenMessage={onOpenMessage} />}
        <p className="kbd-hint"><kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>N</kbd> nova conversa · <kbd>Esc</kbd> fecha a conversa</p>
      </div>
    </section>
  );
}

export default function ChatView(props) {
  const { token, me, entry, summary, usersById, online, typing, highlight, onHighlightDone, toast } = props;
  const { conversation, messages, hasMore } = entry;
  const listRef = useRef(null);
  const composerRef = useRef(null);
  const nearBottom = useRef(true);
  const loadingOlder = useRef(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null);
  const [headerMenu, setHeaderMenu] = useState(null);
  const [laterFor, setLaterFor] = useState(null);
  const later = useLater();
  const [toDelete, setToDelete] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [newBelow, setNewBelow] = useState(0);
  const [showJump, setShowJump] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [flashId, setFlashId] = useState(null);
  const [forwarding, setForwarding] = useState(null);
  const isGroup = conversation.type === "group";
  const peer = conversation.peer;
  const amAdmin = conversation.myRole === "admin";

  // Divisor "mensagens não lidas", calculado só ao abrir.
  const mountedAt = useRef(Date.now());
  const unreadMarker = useRef(undefined);
  if (unreadMarker.current === undefined) {
    const myLastRead = conversation.members.find((member) => member.id === me.id)?.lastReadAt || "";
    const unreadFromOthers = messages.filter((message) => message.senderId !== me.id && message.kind === "text" && message.createdAt > myLastRead);
    const count = Math.max(summary?.unread || 0, unreadFromOthers.length);
    const firstUnread = count > 0 ? messages.filter((message) => message.senderId !== me.id && message.kind === "text").slice(-count)[0] : null;
    unreadMarker.current = firstUnread ? { id: firstUnread.id, count } : null;
  }

  /* ── Rolagem ── */

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const marker = unreadMarker.current && el.querySelector(".unread-divider");
    if (marker) el.scrollTop = marker.offsetTop - 80;
    else el.scrollTop = el.scrollHeight;
  }, []);

  const lastId = messages[messages.length - 1]?.id;
  const firstId = messages[0]?.id;
  const prevLast = useRef(lastId);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Mensagens antigas carregadas no topo: mantém a posição visual.
    if (loadingOlder.current && firstId !== loadingOlder.current.firstId) {
      el.scrollTop = el.scrollHeight - loadingOlder.current.height + loadingOlder.current.top;
      loadingOlder.current = null;
      return;
    }
    if (lastId === prevLast.current) return;
    prevLast.current = lastId;
    const last = messages[messages.length - 1];
    if (last?.senderId === me.id || nearBottom.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      setNewBelow(0);
    } else if (last?.kind === "text") {
      setNewBelow((count) => count + 1);
    }
  }, [lastId, firstId, messages, me.id]);

  function onScroll() {
    const el = listRef.current;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottom.current = distance < 120;
    setShowJump(distance > 400);
    if (nearBottom.current && newBelow) setNewBelow(0);
    if (el.scrollTop < 160 && hasMore && !loadingOlder.current) {
      loadingOlder.current = { firstId, height: el.scrollHeight, top: el.scrollTop };
      const pendingFirst = firstId;
      props.onLoadOlder()
        .catch(() => {})
        .finally(() => setTimeout(() => {
          if (loadingOlder.current?.firstId === pendingFirst) loadingOlder.current = null;
        }, 60));
    }
  }

  const pendingJump = useRef(null);
  const flash = useCallback((target, messageId) => {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(messageId);
    setTimeout(() => setFlashId(null), 1600);
  }, []);

  const jumpTo = useCallback((messageId) => {
    const target = listRef.current?.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
    if (target) return flash(target, messageId);
    // Mensagem fora do que está carregado: busca a janela em volta dela.
    props.onLoadAround(messageId)
      .then((found) => {
        if (found) pendingJump.current = messageId;
        else toast("Essa mensagem não está mais disponível.");
      })
      .catch(() => toast("Não foi possível abrir essa mensagem.", "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash, toast]);

  useEffect(() => {
    const id = pendingJump.current;
    if (!id) return;
    const target = listRef.current?.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
    if (!target) return;
    pendingJump.current = null;
    requestAnimationFrame(() => flash(target, id));
  }, [messages, flash]);

  useEffect(() => {
    if (!highlight) return;
    jumpTo(highlight);
    onHighlightDone();
  }, [highlight, jumpTo, onHighlightDone]);

  /* ── Ações de mensagem ── */

  async function pinMessage(message, pinned) {
    setMenu(null);
    try {
      await api(`/api/messages/${message.id}/pin`, { token, method: "POST", json: { pinned } });
      toast(pinned ? "Mensagem fixada." : "Mensagem desafixada.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function react(message, emoji) {
    setMenu(null);
    try {
      await api(`/api/messages/${message.id}/reactions`, { token, method: "POST", json: { emoji } });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function startReply(message) {
    setMenu(null);
    setEditing(null);
    setReplyTo({ ...message, attachments: message.attachments?.map((file) => ({ ...file, previewSrc: file.kind === "image" ? file.localUrl || fileUrl(file, token) : null })) });
    composerRef.current?.focus();
  }

  function startEdit(message) {
    setMenu(null);
    setReplyTo(null);
    setEditing(message);
    composerRef.current?.setText(message.content);
  }

  async function saveEdit(message, content) {
    setEditing(null);
    if (content === message.content) return;
    try {
      await api(`/api/messages/${message.id}`, { token, method: "PATCH", json: { content } });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function remove(message, scope) {
    setToDelete(null);
    try {
      await api(`/api/messages/${message.id}?scope=${scope}`, { token, method: "DELETE" });
      if (scope === "me") props.onHide(message.id);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const canEdit = (message) => message.senderId === me.id && message.kind === "text" && !message.sticker && !message.deletedAt && message.content
    && Date.now() - Date.parse(message.createdAt) < EDIT_WINDOW_MS;
  const canDeleteForAll = (message) => !message.deletedAt && ["text", "sticker", "poll"].includes(message.kind)
    && ((message.senderId === me.id && Date.now() - Date.parse(message.createdAt) < DELETE_FOR_ALL_WINDOW_MS) || (isGroup && amAdmin));

  function editLast() {
    const last = [...messages].reverse().find((message) => message.senderId === me.id && message.kind === "text" && !message.pending);
    if (last && canEdit(last)) {
      startEdit(last);
      return true;
    }
    return false;
  }

  /* ── Cabeçalho ── */

  const typers = Object.values(typing);
  let subtitle;
  if (typers.length) {
    const action = typers[0].recording ? "gravando áudio…" : "digitando…";
    subtitle = <span className={`typing-line ${typers[0].recording ? "is-recording" : ""}`}>{typers[0].recording && <Mic size={13} className="typing-mic" />}{isGroup ? `${typers.map((item) => item.name.split(" ")[0]).join(", ")} ${typers.length > 1 ? "estão" : "está"} ${action}` : action}</span>;
  } else if (isGroup) {
    subtitle = [...conversation.members.filter((member) => member.id !== me.id).map((member) => member.displayName.split(" ")[0]), "Você"].join(", ");
  } else if (peer) {
    const fresh = usersById.get(peer.id) || peer;
    const presence = props.presenceOf?.(peer.id);
    subtitle = online.has(peer.id)
      ? presence === "call" ? "em chamada" : statusLine(fresh, true)
      : [lastSeenLabel(fresh.lastSeenAt || peer.lastSeenAt), fresh.statusText].filter(Boolean).join(" · ");
  }

  /* ── Lista com separadores ── */

  // Recibo "Visto": a linha embaixo da minha última mensagem; o relógio refaz o "há N min".
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const seen = useMemo(() => seenLine(messages, conversation, me.id, clock), [messages, conversation, me.id, clock]);

  const rows = useMemo(() => {
    const out = [];
    messages.forEach((message, index) => {
      const previous = messages[index - 1];
      if (!previous || !sameDay(previous.createdAt, message.createdAt)) {
        out.push({ type: "day", key: `day-${message.createdAt}`, label: dayLabel(message.createdAt) });
      }
      if (unreadMarker.current?.id === message.id) {
        out.push({ type: "unread", key: "unread", count: unreadMarker.current.count });
      }
      const continued = previous && previous.kind === "text" && message.kind === "text" && previous.senderId === message.senderId
        && sameDay(previous.createdAt, message.createdAt)
        && Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_WINDOW_MS
        && unreadMarker.current?.id !== message.id;
      // A linha anterior deixa de ser a última do bloco quando esta continua.
      if (continued) out[out.length - 1].runNext = true;
      out.push({ type: "message", key: message.id, message, continued });
    });
    return out;
  }, [messages]);

  const mediaList = useMemo(() => messages.flatMap((message) => (message.deletedAt ? [] : (message.attachments || [])
    .filter((file) => file.kind === "image" || file.kind === "video")
    .map((file) => ({ file, message })))), [messages]);

  return (
    <section
      className="chat"
      onDragOver={(event) => {
        if ([...event.dataTransfer.types].includes("Files")) {
          event.preventDefault();
          const items = [...event.dataTransfer.items].filter((item) => item.kind === "file");
          const images = items.filter((item) => /^image\/(jpeg|png|webp|bmp)$/.test(item.type)).length;
          setDragging((current) => (current && current.count === items.length && current.images === images ? current : { count: items.length, images }));
          const box = event.currentTarget.getBoundingClientRect();
          event.currentTarget.style.setProperty("--drop-x", `${event.clientX - box.left}px`);
          event.currentTarget.style.setProperty("--drop-y", `${event.clientY - box.top}px`);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        composerRef.current?.addFiles(event.dataTransfer.files, { edit: true });
      }}
    >
      <header className="chat-header">
        <IconButton label="Voltar" className="back-btn" onClick={props.onBack}><ArrowLeft size={22} /></IconButton>
        <IconButton
          label={props.focusMode ? "Mostrar conversas (Ctrl+Shift+F)" : "Modo foco: esconder conversas (Ctrl+Shift+F)"}
          className={`focus-btn ${props.focusMode ? "on" : ""}`}
          onClick={props.onToggleFocus}
        >
          {props.focusMode ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          {props.focusMode && props.unreadElsewhere > 0 && <em className="rail-badge focus-badge">{props.unreadElsewhere}</em>}
        </IconButton>
        <button className="chat-ident" onClick={props.onInfo}>
          <Avatar src={conversation.avatarUrl} name={conversation.title} size={42} tint={conversation.peer?.id || conversation.id} />
          <span className="ident-text">
            <strong className="ellipsis">{conversation.title || "Grupo"}{conversation.disappearingSeconds ? <Timer className="ident-timer" size={14} aria-label="Mensagens temporárias" /> : null}</strong>
            <small className="ellipsis">{subtitle}</small>
          </span>
        </button>
        <div className="header-actions">
          {conversation.workTools && <button
            className={`tasks-btn ${props.tasksOpen ? "on" : ""} ${summary?.tasks?.late ? "late" : ""}`}
            title="Pendências"
            onClick={props.onTasks}
          >
            <ListChecks size={18} />
            <span>pendências</span>
            {summary?.tasks?.open > 0 && <em>{summary.tasks.open}</em>}
          </button>}
          {(isGroup || peer) && <CallButton voice={props.voice} conversation={conversation} />}
          <IconButton label="Pesquisar na conversa" onClick={props.onSearch}><Search size={20} /></IconButton>
          <IconButton label="Mais opções" onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setHeaderMenu({ x: rect.right - 4, y: rect.bottom + 4 });
          }}><EllipsisVertical size={20} /></IconButton>
        </div>
      </header>

      {conversation.pinned?.length > 0 && (
        <PinnedBar
          pinned={conversation.pinned}
          meId={me.id}
          canUnpin={!isGroup || amAdmin}
          onJump={jumpTo}
          onUnpin={(message) => pinMessage(message, false)}
        />
      )}

      <div className="messages" ref={listRef} onScroll={onScroll}>
        <div className="messages-inner">
          {hasMore ? (
            <div className="older-loader"><Spinner /></div>
          ) : (
            <div className="chat-start">
              {isGroup ? "Início do grupo." : `Início da conversa com ${conversation.title}.`}
            </div>
          )}
          {groupByDay(rows).map((group) => (
          <section key={group.key} className="day-group">
          {group.rows.map((row) => {
            if (row.type === "day") return <div key={row.key} className="day-chip"><span>{row.label}</span></div>;
            if (row.type === "unread") {
              return <div key={row.key} className="unread-divider"><span>{row.count} {row.count === 1 ? "mensagem não lida" : "mensagens não lidas"}</span></div>;
            }
            const { message } = row;
            const mine = message.senderId === me.id;
            return (
              <React.Fragment key={message.clientId || message.id}>
              <Message
                key={message.clientId || message.id}
                animate={Date.parse(message.createdAt) > mountedAt.current - 500}
                message={message}
                mine={mine}
                meId={me.id}
                group={isGroup}
                continued={row.continued}
                runNext={Boolean(row.runNext)}
                status={mine ? receiptFor(message, conversation, me.id) : null}
                token={token}
                highlighted={flashId === message.id}
                usersById={usersById}
                onMenu={setMenu}
                onReact={react}
                onReply={startReply}
                onJump={jumpTo}
                onOpenMedia={(msg, file) => setViewer(mediaList.findIndex((item) => item.file.id === file.id))}
                onRetry={props.onRetry}
                onOpenTask={props.onTasks}
                onJoinCall={() => props.voice.join(conversation.id)}
                toast={toast}
                callActive={Boolean(props.voice.rooms[conversation.id])}
                onDiscard={props.onDiscard}
              />
              {later.byMessage.has(message.id) && <LaterChip item={later.byMessage.get(message.id)} mine={mine} />}
              {seen?.messageId === message.id && (
                <div className={`seen-line ${seen.seenBy.length ? "is-seen" : ""}`} aria-live="polite">
                  {isGroup && seen.seenBy.length > 0 && (
                    <span className="seen-faces">
                      {seen.seenBy.slice(0, 5).map((id) => {
                        const user = usersById?.get(id);
                        return <Avatar key={id} src={user?.avatarUrl} name={user?.displayName || "?"} size={16} tint={id} />;
                      })}
                    </span>
                  )}
                  {seen.text}
                </div>
              )}
              </React.Fragment>
            );
          })}
          </section>
          ))}
          {typers.length > 0 && (() => {
            const recorders = typers.filter((item) => item.recording);
            if (!recorders.length) {
              return (
                <div className="msg-row theirs typing-bubble-row">
                  <div className="bubble typing-bubble"><i /><i /><i /></div>
                </div>
              );
            }
            return (
              <div className="msg-row theirs typing-bubble-row">
                <div className="bubble recording-bubble" role="status">
                  <span className="rec-mic"><Mic size={16} /></span>
                  <span className="rec-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                  <span className="rec-label">{isGroup ? `${recorders.map((item) => item.name.split(" ")[0]).join(", ")} gravando` : "gravando áudio"}</span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {(showJump || newBelow > 0) && (
        <button className="jump-btn" aria-label="Ir para o fim" onClick={() => {
          listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
          setNewBelow(0);
        }}>
          <ArrowDown size={17} />
          {newBelow > 0 && <span>{newBelow} {newBelow === 1 ? "nova" : "novas"}</span>}
        </button>
      )}

      <Composer
        startDialog={props.startDialog}
        onDialogStarted={props.onDialogStarted}
        ref={composerRef}
        token={token}
        conversationId={conversation.id}
        meId={me.id}
        socket={props.socket}
        replyTo={replyTo}
        editing={editing}
        onCancelContext={() => {
          setReplyTo(null);
          setEditing(null);
        }}
        onSend={(payload) => {
          setReplyTo(null);
          nearBottom.current = true;
          props.onSend(payload);
        }}
        onEdit={saveEdit}
        members={conversation.members.filter((member) => member.id !== me.id && !member.deletedAt)}
        isGroup={isGroup}
        onEditLast={editLast}
        toast={toast}
      />

      {dragging && (
        <div className="drop-zone">
          <div>
            <span className="drop-icon"><Paperclip size={30} /></span>
            <strong>Solte para anexar</strong>
            <small>
              {dragging.count === 1 && dragging.images === 1
                ? "A foto abre no editor para cortar, desenhar ou borrar."
                : dragging.count > 1 ? `${dragging.count} arquivos vão para a bandeja.` : "O arquivo vai para a bandeja."}
            </small>
          </div>
        </div>
      )}

      {menu && (
        <PopMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} className={menu.picker ? "picker" : ""}>
          {menu.picker ? (
            <EmojiPicker
              mode="react"
              chosen={(menu.message.reactions || []).filter((item) => item.userId === me.id).map((item) => item.emoji)}
              onPick={(emoji) => react(menu.message, emoji)}
            />
          ) : (
            <>
              {!menu.message.deletedAt && (
                <MenuItem icon={<Smile size={17} />} onClick={() => setMenu({ ...menu, picker: true })}>Reagir</MenuItem>
              )}
              {!menu.message.deletedAt && <MenuItem icon={<Reply size={17} />} onClick={() => startReply(menu.message)}>Responder</MenuItem>}
              {menu.message.content && !menu.message.deletedAt && (
                <MenuItem icon={<Copy size={17} />} onClick={() => {
                  navigator.clipboard?.writeText(menu.message.content);
                  setMenu(null);
                  toast("Mensagem copiada.");
                }}>Copiar</MenuItem>
              )}
              {canEdit(menu.message) && <MenuItem icon={<Pencil size={17} />} onClick={() => startEdit(menu.message)}>Editar</MenuItem>}
              {!menu.message.deletedAt && !menu.message.expiresAt && (menu.message.kind === "text" || menu.message.kind === "sticker") && !menu.message.pending && (
                <MenuItem icon={<Forward size={17} />} onClick={() => { setForwarding(menu.message); setMenu(null); }}>Encaminhar</MenuItem>
              )}
              {!menu.message.deletedAt && (!isGroup || amAdmin) && !menu.message.pending && (() => {
                const pinned = conversation.pinned?.some((item) => item.id === menu.message.id);
                return (
                  <MenuItem icon={pinned ? <PinOff size={17} /> : <Pin size={17} />} onClick={() => pinMessage(menu.message, !pinned)}>
                    {pinned ? "Desafixar" : "Fixar no topo"}
                  </MenuItem>
                );
              })()}
              {menu.message.kind === "sticker" && !menu.message.deletedAt && (
                <MenuItem icon={<StickerIcon size={17} />} onClick={() => {
                  const url = menu.message.content;
                  setMenu(null);
                  saveSticker(token, url).then(() => toast("Figurinha salva.")).catch((error) => toast(error.message, "error"));
                }}>Salvar figurinha</MenuItem>
              )}
              {menu.message.attachments?.some((file) => file.kind === "image") && !menu.message.deletedAt && (
                <MenuItem icon={<StickerIcon size={17} />} onClick={async () => {
                  const file = menu.message.attachments.find((item) => item.kind === "image");
                  setMenu(null);
                  try {
                    const blob = await (await fetch(file.localUrl || fileUrl(file, token))).blob();
                    await createSticker(token, blob);
                    toast("Figurinha criada. Está na aba de figurinhas.");
                  } catch (error) {
                    toast(error.message || "Não foi possível criar a figurinha.", "error");
                  }
                }}>Criar figurinha</MenuItem>
              )}
              {!menu.message.deletedAt && !menu.message.pending && (
                <MenuItem icon={<AlarmClock size={17} />} onClick={() => { setLaterFor(menu.message); setMenu(null); }}>
                  {later.byMessage.has(menu.message.id) ? "Pra depois (trocar horário)" : "Pra depois"}
                </MenuItem>
              )}
              {!menu.message.deletedAt && conversation.workTools && (
                <MenuItem icon={<ListChecks size={17} />} onClick={() => {
                  const source = menu.message;
                  setMenu(null);
                  props.onCreateTask(source);
                }}>Criar pendência</MenuItem>
              )}
              <div className="menu-sep" />
              <MenuItem icon={<Trash2 size={17} />} danger onClick={() => {
                setToDelete(menu.message);
                setMenu(null);
              }}>Apagar</MenuItem>
            </>
          )}
        </PopMenu>
      )}

      {headerMenu && (
        <PopMenu x={headerMenu.x} y={headerMenu.y} onClose={() => setHeaderMenu(null)}>
          <MenuItem icon={<Info size={17} />} onClick={() => { setHeaderMenu(null); props.onInfo(); }}>{isGroup ? "Dados do grupo" : "Dados do contato"}</MenuItem>
          <MenuItem icon={<Images size={17} />} onClick={() => { setHeaderMenu(null); props.onGallery(); }}>Galeria: fotos, arquivos e links</MenuItem>
          {conversation.workTools && (
            <MenuItem className="menu-mobile-only" icon={<ListChecks size={17} />} onClick={() => { setHeaderMenu(null); props.onTasks(); }}>
              Pendências{summary?.tasks?.open > 0 ? ` (${summary.tasks.open})` : ""}
            </MenuItem>
          )}
          {isGroup && conversation.workTools && (
            <MenuItem icon={<Wallet size={17} />} onClick={() => { setHeaderMenu(null); props.onCommissions(); }}>Comissões</MenuItem>
          )}
          <MenuItem icon={summary?.pinnedAt ? <PinOff size={17} /> : <Pin size={17} />} onClick={() => { setHeaderMenu(null); props.onPin(); }}>
            {summary?.pinnedAt ? "Desafixar conversa" : "Fixar conversa"}
          </MenuItem>
          <MenuItem icon={<X size={17} />} onClick={() => { setHeaderMenu(null); props.onBack(); }}>Fechar conversa</MenuItem>
        </PopMenu>
      )}

      {toDelete && (
        <Dialog title="Apagar mensagem?" onClose={() => setToDelete(null)} className="delete-dialog">
          <div className="stacked-actions">
            {canDeleteForAll(toDelete) && (
              <button className="btn danger-text" onClick={() => remove(toDelete, "all")}>Apagar para todos</button>
            )}
            <button className="btn danger-text" onClick={() => remove(toDelete, "me")}>Apagar para mim</button>
            <button className="btn ghost" onClick={() => setToDelete(null)}>Cancelar</button>
          </div>
        </Dialog>
      )}

      {forwarding && (
        <ForwardDialog
          token={token}
          message={forwarding}
          conversations={props.conversations || []}
          currentId={conversation.id}
          onClose={() => setForwarding(null)}
          toast={toast}
        />
      )}

      {laterFor && <LaterDialog message={laterFor} meId={me.id} onClose={() => setLaterFor(null)} toast={toast} />}

      {viewer != null && viewer >= 0 && mediaList[viewer] && (
        <MediaViewer
          items={mediaList}
          index={viewer}
          token={token}
          meId={me.id}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          onReply={(message) => {
            setViewer(null);
            startReply(message);
          }}
        />
      )}
    </section>
  );
}

export function MediaViewer({ items, index, token, meId, onIndex, onClose, onReply, onJump }) {
  const { file, message } = items[index];
  const src = file.localUrl || fileUrl(file, token);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
      if (event.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (event.key === "ArrowRight" && index < items.length - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, items.length, onClose, onIndex]);

  return (
    <div className="viewer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <header className="viewer-bar">
        <div>
          <strong>{message.senderId === meId ? "Você" : message.senderName}</strong>
          <small>{dayLabel(message.createdAt)} às {formatTime(message.createdAt)}</small>
        </div>
        <div className="viewer-actions">
          {onJump && <IconButton label="Ir para a mensagem" onClick={() => onJump(message)}><MessageSquareText size={20} /></IconButton>}
          {onReply && <IconButton label="Responder" onClick={() => onReply(message)}><Reply size={20} /></IconButton>}
          <a className="icon-btn" href={fileUrl(file, token, true)} download={file.originalName} aria-label="Baixar" title="Baixar"><Download size={20} /></a>
          <IconButton label="Fechar" onClick={onClose}><X size={22} /></IconButton>
        </div>
      </header>
      <div className="viewer-stage" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
        {index > 0 && <IconButton label="Anterior" className="viewer-nav prev" onClick={() => onIndex(index - 1)}><ChevronLeft size={28} /></IconButton>}
        {file.kind === "image"
          ? <ZoomImage key={src} src={src} alt={file.originalName} onBackdrop={onClose} />
          : <video key={src} src={src} controls autoPlay playsInline />}
        {index < items.length - 1 && <IconButton label="Próxima" className="viewer-nav next" onClick={() => onIndex(index + 1)}><ChevronRight size={28} /></IconButton>}
      </div>
      {message.content && <p className="viewer-caption">{message.content}</p>}
    </div>
  );
}

function PinnedBar({ pinned, meId, canUnpin, onJump, onUnpin }) {
  const [index, setIndex] = useState(0);
  const current = pinned[Math.min(index, pinned.length - 1)];
  const text = current.kind === "sticker" ? "Figurinha" : current.content || (current.attachments?.[0]?.originalName ?? "Anexo");
  return (
    <div className="pinned-bar">
      <button className="pinned-main" onClick={() => {
        onJump(current.id);
        setIndex((index + 1) % pinned.length);
      }} title="Ir para a mensagem fixada">
        <span className="pinned-dots">{pinned.map((item, itemIndex) => <i key={item.id} className={itemIndex === index % pinned.length ? "on" : ""} />)}</span>
        <Pin size={15} />
        <span className="pinned-text">
          <small>{pinned.length > 1 ? `Fixada ${index % pinned.length + 1} de ${pinned.length}` : "Mensagem fixada"} · {current.senderId === meId ? "você" : current.senderName.split(" ")[0]}</small>
          <span className="ellipsis">{text}</span>
        </span>
      </button>
      {canUnpin && <IconButton label="Desafixar" className="tiny" onClick={() => onUnpin(current)}><X size={15} /></IconButton>}
    </div>
  );
}

function ForwardDialog({ token, message, conversations, currentId, onClose, toast }) {
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const list = conversations
    .filter((item) => item.type !== "channel" && `${item.title || ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (a.id === currentId ? 1 : 0) - (b.id === currentId ? 1 : 0) || (b.updatedAt || "").localeCompare(a.updatedAt || ""));

  async function send() {
    setBusy(true);
    try {
      const { count } = await api(`/api/messages/${message.id}/forward`, { token, method: "POST", json: { conversationIds: selected } });
      toast(count === 1 ? "Mensagem encaminhada." : `Encaminhada para ${count} conversas.`);
      onClose();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Encaminhar para…" onClose={onClose} className="wide" actions={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!selected.length || busy} onClick={send}>
        {busy ? <Spinner /> : <><Forward size={16} /> Encaminhar{selected.length > 1 ? ` (${selected.length})` : ""}</>}
      </button>
    </>}>
      <label className="search-field">
        <Search size={17} />
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar conversa" />
      </label>
      <div className="dialog-list">
        {list.map((item) => {
          const on = selected.includes(item.id);
          return (
            <button
              key={item.id}
              className={`contact-row ${on ? "selected" : ""}`}
              onClick={() => setSelected((current) => (on ? current.filter((id) => id !== item.id) : current.length >= 10 ? current : [...current, item.id]))}
            >
              <Avatar src={item.avatarUrl} name={item.title} size={40} tint={item.id} />
              <span className="row-main"><strong className="ellipsis">{item.title || "Grupo"}</strong><small>{item.type === "group" ? "grupo" : "conversa"}</small></span>
              <span className={`checkbox ${on ? "on" : ""}`}><Check size={14} /></span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

// Cada dia vira um bloco: o chip de data fica preso só dentro do seu dia
// e é empurrado pelo do dia seguinte, em vez de parar em cima dele.
function groupByDay(rows) {
  const groups = [];
  for (const row of rows) {
    if (row.type === "day" || !groups.length) groups.push({ key: row.type === "day" ? row.key : "start", rows: [] });
    groups[groups.length - 1].rows.push(row);
  }
  return groups;
}
