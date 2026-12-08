import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api, uploadWithProgress, useStoredSession } from "../lib/api.js";
import { attachmentLabel, nameColor, setCustomColors } from "../lib/format.js";
import { Toasts, useToasts } from "../ui/index.jsx";
import Login from "./Login.jsx";
import Sidebar from "./Sidebar.jsx";
import ChatView, { EmptyChat } from "./ChatView.jsx";
import InfoPanel from "./InfoPanel.jsx";
import Gallery from "./Gallery.jsx";
import { LaterContext, useLaterValue } from "./Later.jsx";
import { CallStage, RingCard, VoiceDock, useVoice } from "./Voice.jsx";
import Settings from "./Settings.jsx";
import TasksPanel from "./TasksPanel.jsx";
import CommissionsPanel from "./CommissionsPanel.jsx";
import { getPrefs, usePrefs } from "../lib/prefs.js";
import { drafts, syncDrafts } from "../lib/draftSync.js";
import { buzz, loadCustomSound, playSound } from "../lib/sound.js";
import { setFaviconBadge } from "../lib/favicon.js";
import { checkVersion } from "../lib/version.js";
import { applyExpired, expiredIds } from "../lib/expired.js";
import { localNotification, pushStatus, syncPush, disablePush } from "../lib/push.js";

export default function ChatApp() {
  const [session, setSession] = useStoredSession("chat_session");
  if (!session) return <Login onLogin={setSession} />;
  return <Messenger key={session.user.id} session={session} setSession={setSession} />;
}

function Messenger({ session, setSession }) {
  const token = session.token;
  const me = session.user;
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(true);
  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState([]);
  const [online, setOnline] = useState(() => new Set());
  const [conversations, setConversations] = useState([]);
  const [cache, setCache] = useState({});
  const [activeId, setActiveId] = useState(null);
  const [typing, setTyping] = useState({});
  const [infoOpen, setInfoOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlight, setHighlight] = useState(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [channels, setChannels] = useState([]);
  const [prefs, setPrefs] = usePrefs();
  const [tasksOpen, setTasksOpen] = useState(false);
  const [startDialog, setStartDialog] = useState(null);
  const [taskDraft, setTaskDraft] = useState(null);
  const [tasksVersion, setTasksVersion] = useState(0);
  const [commissionsOpen, setCommissionsOpen] = useState(false);
  const [commissionsVersion, setCommissionsVersion] = useState(0);
  const pushOnRef = useRef(false);
  const layers = useRef(0);
  const uiRef = useRef({});
  const [toasts, toast] = useToasts();
  const activeIdRef = useRef(null);
  const cacheRef = useRef(cache);
  const typingTimers = useRef({});
  cacheRef.current = cache;
  activeIdRef.current = activeId;
  useEffect(() => setGalleryOpen(false), [activeId]);

  // Cores de perfil: registradas antes de desenhar, para tudo usar a mesma cor.
  useMemo(() => setCustomColors(users), [users]);

  // A luz de fundo assume a cor da conversa aberta (a mesma do avatar).
  const activeTint = (() => {
    const open = conversations.find((item) => item.id === activeId);
    return open ? (open.peer?.id || open.id) : null;
  })();
  useEffect(() => {
    const root = document.documentElement.style;
    if (activeTint) {
      root.setProperty("--amb-1", nameColor(activeTint));
      const chosen = users.find((user) => user.id === activeTint)?.color;
      root.setProperty("--amb-2", chosen ? `color-mix(in oklab, ${chosen} 55%, #6b4dff)` : nameColor(`${activeTint}~`));
    } else {
      root.removeProperty("--amb-1");
      root.removeProperty("--amb-2");
    }
  }, [activeTint, users]);

  const callTargets = useMemo(() => [...conversations, ...channels.map((channel) => ({ ...channel, type: "channel" }))], [conversations, channels]);
  const voice = useVoice({ socket, me, toast, conversations: callTargets });
  const voiceRef = useRef(voice);
  voiceRef.current = voice;


  useEffect(() => {
    const expire = () => setSession(null);
    window.addEventListener("session-expired", expire);
    return () => window.removeEventListener("session-expired", expire);
  }, [setSession]);

  // Push: renova a inscrição se a permissão já existe; abre conversa vinda de notificação.
  useEffect(() => {
    syncPush(token).then((on) => { pushOnRef.current = on; });
    const fromUrl = new URLSearchParams(window.location.search).get("c");
    if (fromUrl) {
      window.history.replaceState(null, "", "/");
      openConversation(fromUrl);
    }
    const onMessage = (event) => {
      if (event.data?.type === "open-conversation" && event.data.conversationId) openConversation(event.data.conversationId);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Botão voltar do celular/navegador fecha a camada de cima (configurações > painel > conversa).
  uiRef.current = { settingsOpen, infoOpen, searchOpen, tasksOpen, commissionsOpen, activeId };
  useEffect(() => {
    const onPop = () => {
      layers.current = Math.max(0, layers.current - 1);
      const ui = uiRef.current;
      if (ui.settingsOpen) setSettingsOpen(false);
      else if (ui.infoOpen || ui.searchOpen || ui.tasksOpen || ui.commissionsOpen) {
        setInfoOpen(false);
        setSearchOpen(false);
        setTasksOpen(false);
        setCommissionsOpen(false);
      } else if (ui.activeId) setActiveId(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openAside(kind) {
    const ui = uiRef.current;
    if (!ui.infoOpen && !ui.searchOpen && !ui.tasksOpen && !ui.commissionsOpen) pushLayer();
    setInfoOpen(kind === "info");
    setSearchOpen(kind === "search");
    setTasksOpen(kind === "tasks");
    setCommissionsOpen(kind === "commissions");
  }

  function pushLayer() {
    layers.current += 1;
    window.history.pushState({ vychat: layers.current }, "");
  }

  function closeLayer(fallback) {
    if (layers.current > 0) window.history.back();
    else fallback();
  }

  const refreshList = useCallback(async () => {
    const data = await api("/api/conversations", { token });
    setConversations(data.conversations);
    return data.conversations;
  }, [token]);

  const refreshUsers = useCallback(async () => {
    const data = await api("/api/users", { token });
    setUsers(data.users);
  }, [token]);

  const loadConversation = useCallback(async (id) => {
    const data = await api(`/api/conversations/${id}`, { token });
    setCache((current) => {
      const previous = current[id];
      // Mantém mensagens mais antigas já carregadas e envios ainda pendentes.
      const fetchedIds = new Set(data.messages.map((message) => message.id));
      const firstFetched = data.messages[0]?.createdAt;
      const older = (previous?.messages || []).filter((message) => !message.pending && !fetchedIds.has(message.id) && firstFetched && message.createdAt < firstFetched);
      const pending = (previous?.messages || []).filter((message) => message.pending);
      return {
        ...current,
        [id]: {
          conversation: data.conversation,
          messages: [...older, ...data.messages, ...pending],
          hasMore: older.length ? previous.hasMore : data.hasMore
        }
      };
    });
    return data;
  }, [token]);

  // Carrega a janela de mensagens em volta de uma mensagem antiga (busca, fixadas, respostas).
  const loadAround = useCallback(async (conversationId, messageId) => {
    const data = await api(`/api/conversations/${conversationId}?around=${encodeURIComponent(messageId)}`, { token });
    if (!data.messages.some((message) => message.id === messageId)) return false;
    setCache((current) => ({
      ...current,
      [conversationId]: {
        conversation: data.conversation,
        messages: [...data.messages, ...(current[conversationId]?.messages || []).filter((message) => message.pending)],
        hasMore: data.hasMore
      }
    }));
    return true;
  }, [token]);

  const loadOlder = useCallback(async (id) => {
    const entry = cacheRef.current[id];
    const first = entry?.messages.find((message) => !message.pending);
    if (!entry?.hasMore || !first) return;
    const data = await api(`/api/conversations/${id}?before=${encodeURIComponent(first.createdAt)}`, { token });
    setCache((current) => ({
      ...current,
      [id]: { ...current[id], messages: [...data.messages, ...current[id].messages], hasMore: data.hasMore }
    }));
  }, [token]);

  const patchMessages = useCallback((conversationId, updater) => {
    setCache((current) => {
      const entry = current[conversationId];
      if (!entry) return current;
      return { ...current, [conversationId]: { ...entry, messages: updater(entry.messages) } };
    });
  }, []);

  // Mensagens temporárias somem na hora em que vencem, sem esperar a varredura do servidor.
  useEffect(() => {
    const timer = setInterval(() => {
      setCache((current) => {
        let changed = false;
        const next = { ...current };
        Object.entries(current).forEach(([id, entry]) => {
          const gone = entry?.messages ? expiredIds(entry.messages) : [];
          if (!gone.length) return;
          changed = true;
          next[id] = { ...entry, messages: applyExpired(entry.messages, gone) };
        });
        return changed ? next : current;
      });
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  /* ── Socket ── */
  useEffect(() => {
    Promise.all([refreshUsers(), refreshList()])
      .catch((error) => toast(error.message, "error"))
      .finally(() => setReady(true));

    const next = io("/", { auth: { token } });
    let draftsLoaded = false;
    next.on("connect", () => {
      setConnected(true);
      // Rascunhos: na primeira conexão carrega; ao reconectar, pega o que mudou nos outros aparelhos.
      syncDrafts(token, { replace: draftsLoaded });
      draftsLoaded = true;
      checkVersion().then((changed) => changed && setUpdateReady(true));
    });
    next.on("disconnect", () => setConnected(false));
    next.on("connect_error", (error) => {
      setConnected(false);
      if (/Token|Usuário/.test(error.message)) setSession(null);
    });

    next.on("session:revoked", () => {
      next.disconnect();
      setSession(null);
    });
    next.on("presence:list", (ids) => setOnline(new Set(ids)));
    next.on("presence", ({ userId, online: isOnline, lastSeenAt }) => {
      setOnline((current) => {
        const copy = new Set(current);
        if (isOnline) copy.add(userId);
        else copy.delete(userId);
        return copy;
      });
      if (lastSeenAt) {
        setUsers((current) => current.map((user) => (user.id === userId ? { ...user, lastSeenAt } : user)));
      }
    });

    next.on("message:new", (message) => {
      const mine = message.senderId === me.id;
      const isActive = message.conversationId === activeIdRef.current;
      // Conversa aberta só conta como lida se a janela estiver visível e em foco.
      const seenNow = isActive && document.visibilityState === "visible" && document.hasFocus();
      setCache((current) => {
        const entry = current[message.conversationId];
        if (!entry) return current;
        const exists = entry.messages.some((item) => item.id === message.id || (message.clientId && item.id === message.clientId));
        const messages = exists
          ? entry.messages.map((item) => (item.id === message.clientId || item.id === message.id ? message : item))
          : [...entry.messages.filter((item) => !item.pending), message, ...entry.messages.filter((item) => item.pending)];
        return { ...current, [message.conversationId]: { ...entry, messages } };
      });
      setConversations((current) => {
        const found = current.find((conversation) => conversation.id === message.conversationId);
        if (!found) {
          refreshList();
          return current;
        }
        return current.map((conversation) => conversation.id === message.conversationId
          ? {
              ...conversation,
              updatedAt: message.createdAt,
              unread: mine || seenNow || message.kind === "system" ? conversation.unread : conversation.unread + 1,
              lastMessage: {
                id: message.id,
                senderId: message.senderId,
                senderName: message.senderName,
                kind: message.kind,
                content: message.content,
                deleted: false,
                attachmentKind: message.attachments?.[0]?.kind || null,
                fileName: message.attachments?.[0]?.originalName || null,
                createdAt: message.createdAt,
                status: mine ? "sent" : undefined
              }
            }
          : conversation);
      });
      if (!mine) {
        clearTyping(message.conversationId, message.senderId);
        const visible = document.visibilityState === "visible" && document.hasFocus();
        const dnd = (usersByIdRef.current.get(me.id) || me).status === "dnd";
        const mentioned = message.mentions?.some((user) => user.id === me.id);
        if (message.kind !== "system" && !dnd) {
          playSound(message.kind === "task" ? "task" : mentioned ? "mention" : isActive && visible ? "active" : "message");
          // Vibra no celular quando a mensagem não é da conversa que está na tela.
          if (!(isActive && visible)) buzz(mentioned ? [18, 60, 18, 60, 30] : [14, 50, 22]);
        }
        if (isActive && visible) next.emit("conversation:read", { conversationId: message.conversationId });
        else {
          next.emit("conversation:delivered", { conversationId: message.conversationId });
          if (message.kind === "text" || message.kind === "sticker") notify(message);
        }
      }
    });

    next.on("message:updated", (message) => {
      patchMessages(message.conversationId, (messages) => messages.map((item) => (item.id === message.id ? message : item)));
      setConversations((current) => current.map((conversation) => (
        conversation.lastMessage?.id === message.id
          ? { ...conversation, lastMessage: { ...conversation.lastMessage, content: message.content, deleted: Boolean(message.deletedAt), attachmentKind: message.deletedAt ? null : conversation.lastMessage.attachmentKind } }
          : conversation
      )));
    });

    next.on("message:expired", ({ conversationId, ids }) => {
      patchMessages(conversationId, (messages) => applyExpired(messages, ids));
      setCache((current) => {
        const entry = current[conversationId];
        if (!entry?.conversation?.pinned) return current;
        return { ...current, [conversationId]: { ...entry, conversation: { ...entry.conversation, pinned: applyExpired(entry.conversation.pinned, ids) } } };
      });
      refreshList();
    });

    next.on("game:start", ({ title }) => toast(`🎮 ${title}: tá na hora!`));
    next.on("draft:update", (draft) => drafts.applyRemote(draft));
    // Som de notificação próprio: baixa ao entrar e quando muda (em qualquer aparelho).
    api("/api/me/notify-sound", { token }).then(({ sound }) => loadCustomSound(token, sound?.updatedAt)).catch(() => {});
    next.on("notify-sound:changed", (sound) => loadCustomSound(token, sound?.updatedAt));

    next.on("message:hidden", ({ messageId, conversationId }) => {
      patchMessages(conversationId, (messages) => messages.filter((item) => item.id !== messageId));
      refreshList();
    });

    next.on("receipt", ({ conversationId, userId, deliveredAt, readAt }) => {
      setCache((current) => {
        const entry = current[conversationId];
        if (!entry) return current;
        const members = entry.conversation.members.map((member) => member.id === userId
          ? { ...member, lastDeliveredAt: deliveredAt || member.lastDeliveredAt, lastReadAt: readAt || member.lastReadAt }
          : member);
        return { ...current, [conversationId]: { ...entry, conversation: { ...entry.conversation, members } } };
      });
      setConversations((current) => current.map((conversation) => {
        const last = conversation.lastMessage;
        if (conversation.id !== conversationId || !last || last.senderId !== me.id || last.kind !== "text") return conversation;
        if (conversation.type === "group") {
          scheduleListRefresh();
          return conversation;
        }
        const status = readAt && readAt >= last.createdAt ? "read" : deliveredAt && deliveredAt >= last.createdAt && last.status !== "read" ? "delivered" : last.status;
        return { ...conversation, lastMessage: { ...last, status } };
      }));
    });

    const loadChannels = () => api("/api/channels", { token }).then((data) => setChannels(data.channels)).catch(() => {});
    loadChannels();
    next.on("channels:changed", loadChannels);

    next.on("commissions:changed", () => setCommissionsVersion((value) => value + 1));

    next.on("tasks:changed", () => {
      setTasksVersion((value) => value + 1);
      scheduleListRefresh();
    });

    next.on("conversation:read-self", ({ conversationId }) => {
      setConversations((current) => current.map((conversation) => (conversation.id === conversationId ? { ...conversation, unread: 0 } : conversation)));
    });

    next.on("typing", ({ conversationId, userId, name, typing: isTyping, recording }) => {
      const key = `${conversationId}:${userId}`;
      clearTimeout(typingTimers.current[key]);
      if (isTyping || recording) {
        setTyping((current) => ({ ...current, [conversationId]: { ...(current[conversationId] || {}), [userId]: { name, recording } } }));
        typingTimers.current[key] = setTimeout(() => clearTyping(conversationId, userId), 6000);
      } else {
        clearTyping(conversationId, userId);
      }
    });

    next.on("conversation:changed", ({ conversationId }) => {
      refreshList();
      if (cacheRef.current[conversationId]) loadConversation(conversationId).catch(() => {});
    });

    next.on("conversation:removed", ({ conversationId }) => {
      setConversations((current) => current.filter((conversation) => conversation.id !== conversationId));
      setCache((current) => {
        const copy = { ...current };
        delete copy[conversationId];
        return copy;
      });
      if (activeIdRef.current === conversationId) {
        setActiveId(null);
        setInfoOpen(false);
      }
    });

    next.on("user:updated", (user) => {
      setUsers((current) => current.map((item) => (item.id === user.id ? { ...item, ...user } : item)));
      if (user.id === me.id) setSession({ token, user });
      refreshList();
    });

    setSocket(next);
    return () => next.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const refreshTimer = useRef(null);
  function scheduleListRefresh() {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => refreshList().catch(() => {}), 400);
  }

  function clearTyping(conversationId, userId) {
    setTyping((current) => {
      if (!current[conversationId]?.[userId]) return current;
      const copy = { ...current[conversationId] };
      delete copy[userId];
      return { ...current, [conversationId]: copy };
    });
  }

  function notify(message) {
    if ((usersByIdRef.current.get(me.id) || me).status === "dnd") return;
    // Com push ativo o servidor já avisa; aqui só cobre quem não ativou o push.
    if (pushOnRef.current) return;
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    const conversation = conversationsRef.current.find((item) => item.id === message.conversationId);
    const body = message.kind === "sticker" ? "Figurinha" : message.content?.trim() || attachmentLabel(message.attachments?.[0]?.kind, message.attachments?.[0]?.originalName) || "Nova mensagem";
    const isGroup = conversation?.type === "group";
    localNotification({
      title: (isGroup ? conversation.title : message.senderName) || "VyChat",
      body: isGroup ? `${message.senderName}: ${body}` : body,
      tag: message.conversationId,
      conversationId: message.conversationId
    }).catch(() => {});
  }
  const usersByIdRef = useRef(new Map());
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  /* ── Conversa ativa ── */
  useEffect(() => {
    if (!activeId) return;
    setSearchOpen(false);
    loadConversation(activeId)
      .then(() => {
        socket?.emit("conversation:read", { conversationId: activeId });
        setConversations((current) => current.map((conversation) => (conversation.id === activeId ? { ...conversation, unread: 0 } : conversation)));
      })
      .catch((error) => {
        toast(error.message, "error");
        setActiveId(null);
      });
  }, [activeId, socket, loadConversation]);

  // Ao voltar para a aba, marca a conversa aberta como lida.
  useEffect(() => {
    const onFocus = () => {
      if (activeIdRef.current && document.visibilityState === "visible") {
        const id = activeIdRef.current;
        socket?.emit("conversation:read", { conversationId: id });
        setConversations((current) => current.map((conversation) => (conversation.id === id && conversation.unread ? { ...conversation, unread: 0 } : conversation)));
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [socket]);

  const totalUnread = conversations.reduce((sum, conversation) => sum + (conversation.unread > 0 ? 1 : 0), 0);
  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) VyChat` : "VyChat";
    setFaviconBadge(totalUnread);
    if (totalUnread) navigator.setAppBadge?.(totalUnread).catch(() => {});
    else navigator.clearAppBadge?.().catch(() => {});
  }, [totalUnread]);

  // Versão nova publicada: atualiza sozinho se a pessoa não estiver no meio de algo.
  useEffect(() => {
    checkVersion();
    const timer = setInterval(() => checkVersion().then((changed) => changed && setUpdateReady(true)), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!updateReady) return undefined;
    const tryReload = () => {
      const typing = document.activeElement?.tagName === "TEXTAREA" && document.activeElement.value;
      if (!voiceRef.current?.call && !typing && document.visibilityState === "hidden") window.location.reload();
    };
    document.addEventListener("visibilitychange", tryReload);
    return () => document.removeEventListener("visibilitychange", tryReload);
  }, [updateReady]);

  // Ctrl+Shift+F: esconde/mostra a barra lateral (modo foco).
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setPrefs({ focusMode: !prefs.focusMode });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prefs.focusMode, setPrefs]);

  // Esc fecha a conversa (como no WhatsApp Web), se nada mais estiver aberto.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const ui = uiRef.current;
      if (!ui.settingsOpen && !ui.infoOpen && !ui.searchOpen && !ui.tasksOpen && !ui.commissionsOpen && !ui.activeId) return;
      closeLayer(() => {
        setSettingsOpen(false);
        setInfoOpen(false);
        setSearchOpen(false);
        setTasksOpen(false);
        setCommissionsOpen(false);
        setActiveId(null);
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen, infoOpen]);

  /* ── Ações ── */

  async function openDirect(userId) {
    const existing = conversations.find((conversation) => conversation.type === "direct" && conversation.peer?.id === userId);
    if (existing) return openConversation(existing.id);
    const data = await api("/api/conversations", { token, method: "POST", json: { type: "direct", directUserId: userId } });
    await refreshList();
    openConversation(data.conversation.id);
  }

  // Canal de voz não tem conversa: abre a janela da chamada.
  function openCallTarget(id) {
    if (channels.some((channel) => channel.id === id)) voice.setStageOpen(true);
    else openConversation(id);
  }

  function openConversation(id, { tasks = false } = {}) {
    const ui = uiRef.current;
    if (!ui.activeId) pushLayer();
    if (tasks && !ui.tasksOpen) pushLayer();
    setTasksOpen(tasks);
    setCommissionsOpen(false);
    setSearchOpen(false);
    setInfoOpen(false);
    setHighlight(null);
    setActiveId(id);
  }

  async function sendMessage(conversationId, { text = "", files = [], replyTo = null, sticker = null }) {
    if (getPrefs().sendSound) playSound("sent");
    buzz(8);
    const clientId = `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const optimistic = {
      id: clientId,
      clientId,
      pending: true,
      progress: files.length ? 0 : null,
      conversationId,
      senderId: me.id,
      senderName: me.displayName,
      kind: sticker ? "sticker" : "text",
      content: sticker || text,
      createdAt: new Date().toISOString(),
      reactions: [],
      replyTo: replyTo ? {
        id: replyTo.id,
        senderId: replyTo.senderId,
        senderName: replyTo.senderName,
        content: replyTo.kind === "sticker" ? "" : replyTo.content,
        sticker: replyTo.kind === "sticker" ? replyTo.content : null,
        attachmentKind: replyTo.attachments?.[0]?.kind || null
      } : null,
      attachments: files.map((file, index) => ({
        id: `${clientId}-${index}`,
        originalName: file.name,
        mimeType: file.type,
        size: file.size,
        kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "file",
        localUrl: URL.createObjectURL(file)
      })),
      retry: { text, files, replyTo, sticker }
    };
    patchMessages(conversationId, (messages) => [...messages, optimistic]);

    const body = new FormData();
    body.append("content", text);
    body.append("clientId", clientId);
    if (sticker) body.append("sticker", sticker);
    if (replyTo) body.append("replyToMessageId", replyTo.id);
    files.forEach((file) => body.append("attachments", file));
    try {
      const data = await uploadWithProgress(`/api/conversations/${conversationId}/messages`, {
        token,
        body,
        onProgress: files.length ? (progress) => patchMessages(conversationId, (messages) => messages.map((item) => (item.id === clientId ? { ...item, progress } : item))) : null
      });
      patchMessages(conversationId, (messages) => {
        const alreadyArrived = messages.some((item) => item.id === data.message.id);
        return alreadyArrived
          ? messages.filter((item) => item.id !== clientId)
          : messages.map((item) => (item.id === clientId ? { ...data.message, clientId } : item));
      });
    } catch (error) {
      patchMessages(conversationId, (messages) => messages.map((item) => (item.id === clientId ? { ...item, pending: false, failed: true, error: error.message } : item)));
    }
  }

  function retryMessage(message) {
    patchMessages(message.conversationId, (messages) => messages.filter((item) => item.id !== message.id));
    sendMessage(message.conversationId, message.retry);
  }

  function discardMessage(message) {
    patchMessages(message.conversationId, (messages) => messages.filter((item) => item.id !== message.id));
  }

  async function togglePin(conversation) {
    try {
      await api(`/api/conversations/${conversation.id}/pin`, { token, method: "PATCH", json: { pinned: !conversation.pinnedAt } });
      await refreshList();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const active = activeId ? cache[activeId] : null;
  const activeSummary = conversations.find((conversation) => conversation.id === activeId);
  const usersById = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);
  usersByIdRef.current = usersById;
  // Convites "Bora jogar?" já carregados, para a faixa "Agora" saber quem está jogando.
  const games = useMemo(() => Object.values(cache).flatMap((entry) => (entry?.messages || []).filter((message) => message.game && !message.deletedAt).map((message) => message.game)), [cache]);
  // Presença: em chamada > status escolhido > online.
  const presenceOf = useCallback((userId) => {
    if (!online.has(userId)) return null;
    const inCall = Object.values(voice.rooms).some((room) => room.participants.some((participant) => participant.user.id === userId));
    if (inCall) return "call";
    return usersById.get(userId)?.status || "available";
  }, [online, voice.rooms, usersById]);

  // "Pra depois": lembretes de mensagens desta pessoa.
  const [laterItems, setLaterItems] = useState([]);
  const loadLater = useCallback(() => api("/api/later", { token }).then((data) => setLaterItems(data.items)).catch(() => {}), [token]);
  const setLater = useCallback(async (messageId, at) => {
    await api(`/api/messages/${messageId}/later`, { token, method: "POST", json: { at } });
    await loadLater();
  }, [token, loadLater]);
  const cancelLater = useCallback(async (id) => {
    setLaterItems((current) => current.filter((item) => item.id !== id));
    await api(`/api/later/${id}`, { token, method: "DELETE" }).catch(() => loadLater());
  }, [token, loadLater]);
  const laterValue = useLaterValue(laterItems, setLater, cancelLater);
  useEffect(() => {
    if (!socket) return undefined;
    const onDue = (item) => {
      loadLater();
      toast(`⏰ Pra depois · ${item.senderId === me.id ? "Você" : item.senderName.split(" ")[0]}: ${item.preview}`);
    };
    socket.on("connect", loadLater);
    socket.on("later:changed", loadLater);
    socket.on("later:due", onDue);
    if (socket.connected) loadLater();
    return () => {
      socket.off("connect", loadLater);
      socket.off("later:changed", loadLater);
      socket.off("later:due", onDue);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, loadLater]);

  if (!ready) {
    return (
      <main className="boot">
        <div className="boot-mark" aria-hidden="true"><span /><span /><span /></div>
      </main>
    );
  }

  return (
    <LaterContext.Provider value={laterValue}>
    <main className={`app ${activeId ? "has-active" : ""} ${prefs.focusMode && activeId ? "focus" : ""} ${infoOpen || searchOpen || tasksOpen || commissionsOpen ? "has-aside" : ""}`}>
      {!connected && <div className="offline-bar">Sem conexão. Tentando reconectar…</div>}
      {connected && updateReady && (
        <div className="update-bar">
          Há uma versão nova do VyChat.
          <button onClick={() => window.location.reload()}>Atualizar agora</button>
        </div>
      )}
      <Sidebar
        token={token}
        me={me}
        users={users}
        online={online}
        conversations={conversations}
        typing={typing}
        activeId={activeId}
        onSettings={() => {
          pushLayer();
          setSettingsOpen(true);
        }}
        onOpen={(id) => openConversation(id)}
        onOpenMessage={(conversationId, messageId) => {
          openConversation(conversationId);
          setTimeout(() => setHighlight(messageId), 350);
        }}
        tasksVersion={tasksVersion}
        voiceRooms={voice.rooms}
        games={games}
        presenceOf={presenceOf}
        meStatus={usersById.get(me.id) || me}
        voice={voice}
        channels={channels}
        dock={<VoiceDock voice={voice} conversations={callTargets} onOpenConversation={openCallTarget} toast={toast} />}
        onOpenTasks={(id) => openConversation(id, { tasks: true })}
        onOpenDirect={(userId) => openDirect(userId).catch((error) => toast(error.message, "error"))}
        onPin={togglePin}
        onGroupCreated={async (conversation) => {
          await refreshList();
          openConversation(conversation.id);
        }}
        toast={toast}
      />
      {active ? (
        <ChatView
          key={activeId}
          token={token}
          socket={socket}
          me={me}
          entry={active}
          summary={activeSummary}
          usersById={usersById}
          online={online}
          typing={typing[activeId] || {}}
          highlight={highlight}
          startDialog={startDialog?.id === activeId ? startDialog.dialog : null}
          onDialogStarted={() => setStartDialog(null)}
          onHighlightDone={() => setHighlight(null)}
          onBack={() => closeLayer(() => setActiveId(null))}
          onInfo={() => openAside("info")}
          onGallery={() => setGalleryOpen(true)}
          onSearch={() => openAside("search")}
          tasksOpen={tasksOpen}
          onTasks={() => (tasksOpen ? closeLayer(() => setTasksOpen(false)) : openAside("tasks"))}
          focusMode={prefs.focusMode}
          unreadElsewhere={conversations.filter((conversation) => conversation.id !== activeId && conversation.unread > 0).length}
          onToggleFocus={() => setPrefs({ focusMode: !prefs.focusMode })}
          onCommissions={() => openAside("commissions")}
          onCreateTask={(message) => {
            setTaskDraft(message);
            openAside("tasks");
          }}
          onPin={() => activeSummary && togglePin(activeSummary)}
          voice={voice}
          presenceOf={presenceOf}
          onLoadOlder={() => loadOlder(activeId)}
          onLoadAround={(messageId) => loadAround(activeId, messageId)}
          conversations={conversations}
          onSend={(payload) => sendMessage(activeId, payload)}
          onRetry={retryMessage}
          onDiscard={discardMessage}
          onHide={(messageId) => patchMessages(activeId, (messages) => messages.filter((item) => item.id !== messageId))}
          toast={toast}
        />
      ) : (
        <EmptyChat
          loading={Boolean(activeId)}
          me={usersById.get(me.id) || me}
          conversations={conversations}
          online={online}
          onOpen={(id) => openConversation(id)}
          onGame={(id) => { setStartDialog({ id, dialog: "game" }); openConversation(id); }}
          onCall={(id) => { openConversation(id); voice.join(id); }}
          onOpenMessage={(conversationId, messageId) => {
            openConversation(conversationId);
            setTimeout(() => setHighlight(messageId), 350);
          }}
        />
      )}
      {active && tasksOpen && (
        <aside className="aside" key="tasks">
          <TasksPanel
            token={token}
            me={me}
            entry={active}
            version={tasksVersion}
            draft={taskDraft}
            onDraftUsed={() => setTaskDraft(null)}
            onClose={() => closeLayer(() => setTasksOpen(false))}
            onJump={(messageId) => setHighlight(messageId)}
            toast={toast}
          />
        </aside>
      )}
      {active && commissionsOpen && active.conversation.type === "group" && (
        <aside className="aside" key="commissions">
          <CommissionsPanel
            token={token}
            me={me}
            entry={active}
            version={commissionsVersion}
            onClose={() => closeLayer(() => setCommissionsOpen(false))}
            toast={toast}
          />
        </aside>
      )}
      {active && !tasksOpen && !commissionsOpen && (infoOpen || searchOpen) && (
        <InfoPanel
          mode={searchOpen ? "search" : "info"}
          token={token}
          me={me}
          entry={active}
          usersById={usersById}
          online={online}
          onClose={() => closeLayer(() => {
            setInfoOpen(false);
            setSearchOpen(false);
          })}
          onJump={(messageId) => setHighlight(messageId)}
          onOpenGallery={() => setGalleryOpen(true)}
          onOpenTasks={() => openAside("tasks")}
          presenceOf={presenceOf}
          onOpenCommissions={() => openAside("commissions")}
          summary={activeSummary}
          onOpenDirect={(userId) => openDirect(userId).catch((error) => toast(error.message, "error"))}
          onLeft={() => {
            setInfoOpen(false);
            setActiveId(null);
            refreshList();
          }}
          toast={toast}
        />
      )}
      {settingsOpen && (
        <Settings
          token={token}
          me={me}
          onClose={() => closeLayer(() => setSettingsOpen(false))}
          onProfileSaved={(user) => setSession({ token, user })}
          socket={socket}
          onSession={(data) => setSession({ token: data.token, user: data.user })}
          onPushChange={(on) => { pushOnRef.current = on; }}
          onLogout={async () => {
            await disablePush(token).catch(() => {});
            socket?.disconnect();
            setSession(null);
          }}
          toast={toast}
        />
      )}
      {voice.call && activeId && (
        <div className="mobile-dock">
          <VoiceDock voice={voice} conversations={callTargets} onOpenConversation={openCallTarget} toast={toast} />
        </div>
      )}
      <RingCard voice={voice} />
      <CallStage voice={voice} conversations={callTargets} />
      {galleryOpen && active && (
        <Gallery
          token={token}
          conversation={active.conversation}
          meId={me.id}
          onClose={() => setGalleryOpen(false)}
          onJump={(messageId) => {
            setGalleryOpen(false);
            setHighlight(messageId);
          }}
        />
      )}
      <Toasts items={toasts} />
    </main>
    </LaterContext.Provider>
  );
}
