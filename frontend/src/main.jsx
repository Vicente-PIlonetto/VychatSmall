import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  ArrowLeft,
  Edit3,
  FileDown,
  Image,
  Maximize2,
  MessageSquarePlus,
  Mic,
  Minimize2,
  Settings,
  Paperclip,
  Phone,
  PhoneOff,
  Reply,
  Search,
  Send,
  Users,
  Video,
  X
} from "lucide-react";
import "./styles.css";

const apiBase = "";
const isAdminPort = window.location.pathname.startsWith("/admin");

if ("serviceWorker" in navigator) {
  let serviceWorkerRefreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (serviceWorkerRefreshing) return;
    serviceWorkerRefreshing = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js")
      .then((registration) => registration.update())
      .catch(() => {});
  });
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

async function api(path, options = {}) {
  const res = await fetch(`${apiBase}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Erro de requisição.");
  return data;
}

function initials(name = "?") {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";
}

function Login({ admin, onLogin }) {
  const [username, setUsername] = useState(admin ? "admin" : "");
  const [password, setPassword] = useState(admin ? "admin123" : "");
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setError("");
    try {
      const path = admin ? "/api/admin/auth/login" : "/api/auth/login";
      const data = await api(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      onLogin(data);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="login-shell">
      <form className="login-panel" onSubmit={submit}>
        <div>
          {admin && <p className="eyebrow">Controle administrativo</p>}
          <h1>{admin ? "Admin" : "VyChat Small"}</h1>
        </div>
        <label>
          Usuário
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
        </label>
        <label>
          Senha
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit">{admin ? "Entrar no admin" : "Entrar"}</button>
      </form>
    </main>
  );
}

function AdminApp() {
  const [session, setSession] = useStoredSession("chat_admin_session");
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ username: "", displayName: "", password: "", role: "user" });
  const [error, setError] = useState("");

  useEffect(() => {
    if (!session) return;
    api("/api/admin/users", { headers: authHeaders(session.token) })
      .then((data) => setUsers(data.users))
      .catch((err) => setError(err.message));
  }, [session]);

  if (!session) return <Login admin onLogin={setSession} />;

  async function create(event) {
    event.preventDefault();
    setError("");
    try {
      const data = await api("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(session.token) },
        body: JSON.stringify(form)
      });
      setUsers((current) => [...current, data.user]);
      setForm({ username: "", displayName: "", password: "", role: "user" });
    } catch (err) {
      setError(err.message);
    }
  }

  async function patchUser(id, payload) {
    const data = await api(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders(session.token) },
      body: JSON.stringify(payload)
    });
    setUsers((current) => current.map((user) => (user.id === id ? data.user : user)));
  }

  async function deleteUserAccount(user) {
    if (!window.confirm(`Apagar o usuário ${user.displayName}?`)) return;
    await api(`/api/admin/users/${user.id}`, {
      method: "DELETE",
      headers: authHeaders(session.token)
    });
    setUsers((current) => current.filter((item) => item.id !== user.id));
  }

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <div>
          <p className="eyebrow">Administração</p>
          <h1>Usuários e senhas</h1>
        </div>
        <button onClick={() => setSession(null)}>Sair</button>
      </header>
      <section className="admin-grid">
        <form className="admin-card" onSubmit={create}>
          <h2>Novo usuário</h2>
          <input placeholder="Usuário" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
          <input placeholder="Nome exibido" value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} />
          <input placeholder="Senha" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            <option value="user">Usuário</option>
            <option value="admin">Admin</option>
          </select>
          {error && <p className="error">{error}</p>}
          <button className="primary">Criar</button>
        </form>
        <div className="admin-card users-table">
          <h2>Contas</h2>
          {users.map((user) => (
            <div className="user-row" key={user.id}>
              <span className={user.active ? "presence online" : "presence offline"} />
              <strong>{user.displayName}</strong>
              <small>{user.username} · {user.role}</small>
              <button onClick={() => patchUser(user.id, { active: !user.active })}>{user.active ? "Desativar" : "Ativar"}</button>
              <button onClick={() => {
                const password = window.prompt("Nova senha:");
                if (password) patchUser(user.id, { password });
              }}>Senha</button>
              <button onClick={() => deleteUserAccount(user)}>Apagar</button>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function ChatApp() {
  const [session, setSession] = useStoredSession("chat_session");
  const [socket, setSocket] = useState(null);
  const [users, setUsers] = useState([]);
  const [online, setOnline] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [groups, setGroups] = useState([]);
  const [bootLoading, setBootLoading] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [unread, setUnread] = useState({});
  const [floating, setFloating] = useState([]);
  const [groupModal, setGroupModal] = useState(false);
  const [profileModal, setProfileModal] = useState(false);
  const activeIdRef = useRef(null);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    setBootLoading(true);
    refreshBase(session.token, setUsers, setConversations, setGroups)
      .finally(() => setBootLoading(false));
    const next = io("/", { auth: { token: session.token } });
    next.on("presence:update", setOnline);
    next.on("message:new", (message) => {
      if (message.conversationId === activeIdRef.current) setMessages((current) => [...current, message]);
      if (message.conversationId !== activeIdRef.current) setUnread((current) => ({ ...current, [message.conversationId]: (current[message.conversationId] || 0) + 1 }));
      setConversations((current) => current.map((c) => c.id === message.conversationId ? { ...c, lastMessage: message.content || "Anexo" } : c));
      showDesktopNotification(message, session.user.id);
    });
    next.on("message:edited", (message) => {
      setMessages((current) => current.map((item) => item.id === message.id ? message : item));
    });
    next.on("group:deleted", ({ conversationId }) => {
      setGroups((current) => current.filter((group) => group.id !== conversationId));
      setConversations((current) => current.filter((conversation) => conversation.id !== conversationId));
      if (activeIdRef.current === conversationId) {
        setActiveId(null);
        setActive(null);
        setMessages([]);
      }
    });
    setSocket(next);
    return () => next.disconnect();
  }, [session]);

  useEffect(() => {
    if (!session || !activeId) return;
    api(`/api/conversations/${activeId}`, { headers: authHeaders(session.token) }).then((data) => {
      if (data.conversation?.type === "direct" && data.conversation.members.some((member) => member.deletedAt || member.role === "admin" || member.username === "admin")) {
        setActiveId(null);
        setActive(null);
        setMessages([]);
        return;
      }
      setActive(data.conversation);
      setMessages(data.messages);
      setUnread((current) => ({ ...current, [activeId]: 0 }));
      socket?.emit("conversation:join", { conversationId: activeId });
    }).catch(() => {
      setActiveId(null);
      setActive(null);
      setMessages([]);
    });
  }, [session, activeId, socket]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      setActiveId(null);
      setActive(null);
      setMessages([]);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!session) return <Login onLogin={setSession} />;

  if (bootLoading) {
    return (
      <main className="loading-shell">
        <div>
          <h1>VyChat Small</h1>
          <p>Carregando conversas...</p>
        </div>
      </main>
    );
  }

  const onlineIds = new Set(online.map((user) => user.id));
  const chatUsers = users.filter((u) => u.id !== session.user.id && u.role !== "admin" && u.username !== "admin");
  const chatConversations = conversations.filter((conversation) => (
    conversation.type !== "direct" ||
    !conversation.members?.some((member) => member.deletedAt || member.role === "admin" || member.username === "admin")
  ));

  return (
    <main className={`app-shell ${activeId ? "conversation-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <div>
            <span className="product-mark">VS</span>
            <h1>VyChat Small</h1>
          </div>
          <div className="brand-actions">
            <button className="avatar-button" title="Foto do usuário" onClick={() => setProfileModal(true)}>
              <Avatar user={session.user} size="mini" />
            </button>
            <button title="Criar grupo" onClick={() => setGroupModal(true)}><MessageSquarePlus size={18} /></button>
            <button title="Sair" onClick={() => setSession(null)}><X size={18} /></button>
          </div>
        </div>
        <div className="search-box">
          <Search size={17} />
          <input value={sidebarSearch} onChange={(event) => setSidebarSearch(event.target.value)} placeholder="Pesquisar usuários ou conversas" />
        </div>
        <UnifiedList
          token={session.token}
          users={chatUsers}
          onlineIds={onlineIds}
          conversations={chatConversations}
          groups={groups}
          query={sidebarSearch}
          activeId={activeId}
          unread={unread}
          onOpenConversation={(conversationId) => setActiveId(conversationId)}
          onGroupsChanged={setGroups}
          onCreated={(conversation) => {
            setConversations((current) => [conversation, ...current.filter((c) => c.id !== conversation.id)]);
            setActiveId(conversation.id);
          }}
        />
      </aside>
      <ChatPanel
        token={session.token}
        socket={socket}
        currentUser={session.user}
        conversation={active}
        messages={messages}
        users={users}
        onlineIds={onlineIds}
        onFloat={(conversation) => setFloating((current) => current.some((item) => item.id === conversation.id) ? current : [...current, conversation])}
        onBack={() => {
          setActiveId(null);
          setActive(null);
          setMessages([]);
        }}
      />
      {floating.map((conversation) => (
        <FloatingChat key={conversation.id} conversation={conversation} onClose={() => setFloating((current) => current.filter((item) => item.id !== conversation.id))} />
      ))}
      {groupModal && (
        <GroupModal
          token={session.token}
          users={chatUsers}
          onClose={() => setGroupModal(false)}
          onCreated={(conversation) => {
            setConversations((current) => [conversation, ...current.filter((c) => c.id !== conversation.id)]);
            setGroups((current) => [{ ...conversation, isMember: true, requestStatus: null }, ...current.filter((c) => c.id !== conversation.id)]);
            setActiveId(conversation.id);
            setGroupModal(false);
          }}
        />
      )}
      {profileModal && (
        <ProfileModal
          token={session.token}
          user={session.user}
          onClose={() => setProfileModal(false)}
          onSaved={(user) => {
            setSession({ ...session, user });
            setProfileModal(false);
          }}
        />
      )}
    </main>
  );
}

function showDesktopNotification(message, currentUserId) {
  if (message.senderId === currentUserId) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const hasAttachments = message.attachments?.length > 0;
  const body = message.content?.trim() || (hasAttachments ? "Enviou um anexo" : "Nova mensagem");
  const notification = new Notification(message.senderName || "VyChat Small", {
    body,
    tag: message.conversationId,
    silent: false
  });
  notification.onclick = () => {
    window.focus();
    notification.close();
  };
}

function Avatar({ user, conversation, size = "" }) {
  const url = user?.avatarUrl || conversation?.avatarUrl;
  const label = user?.displayName || conversation?.title || "Chat";
  return (
    <span className={`avatar ${size}`}>
      {url ? <img src={url} alt="" /> : initials(label)}
    </span>
  );
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function filesFromClipboard(clipboardData) {
  if (!clipboardData) return [];
  const itemFiles = [...(clipboardData.items || [])]
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter(Boolean);
  const directFiles = [...(clipboardData.files || [])];
  const allFiles = [...itemFiles, ...directFiles];
  const seen = new Set();
  return allFiles.filter((file) => {
    const key = `${file.size}:${file.type || "file"}:${normalizedClipboardName(file.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizedClipboardName(name = "") {
  const lower = name.toLowerCase();
  return lower === "image.png" || lower === "image.jpeg" || lower === "image.jpg" ? "clipboard-image" : lower;
}

function formatDuration(totalSeconds = 0) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function createAudioRecorder(stream) {
  if (window.MediaRecorder) {
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
    const candidates = isSafari
      ? ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm"]
      : [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
      "audio/aac"
    ];
    const supported = window.MediaRecorder.isTypeSupported
      ? candidates.filter((type) => MediaRecorder.isTypeSupported(type))
      : [];
    for (const mimeType of supported) {
      try {
        return { recorder: new MediaRecorder(stream, { mimeType }), mimeType };
      } catch {
        // Alguns navegadores anunciam suporte, mas rejeitam no construtor.
      }
    }
    try {
      return { recorder: new MediaRecorder(stream), mimeType: "" };
    } catch {
      // Fallback abaixo grava WAV via Web Audio API.
    }
  }
  return { recorder: createWavRecorder(stream), mimeType: "audio/wav" };
}

function createWavRecorder(stream) {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) throw new TypeError("AudioContext indisponível");
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const silentGain = context.createGain();
  silentGain.gain.value = 0;
  const chunks = [];
  const recorder = {
    mimeType: "audio/wav",
    stream,
    ondataavailable: null,
    onstop: null,
    onerror: null,
    start() {
      processor.onaudioprocess = (event) => {
        chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(context.destination);
    },
    requestData() {},
    stop() {
      try {
        processor.disconnect();
        silentGain.disconnect();
        source.disconnect();
        recorder.ondataavailable?.({ data: encodeWav(chunks, context.sampleRate) });
      } catch (error) {
        recorder.onerror?.(error);
      } finally {
        context.close?.();
        recorder.onstop?.();
      }
    }
  };
  return recorder;
}

function encodeWav(chunks, sampleRate) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, length * 2, true);
  let offset = 44;
  chunks.forEach((chunk) => {
    for (let index = 0; index < chunk.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, chunk[index]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  });
  return new Blob([view], { type: "audio/wav" });
}

function writeString(view, offset, value) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function audioExtension(mimeType = "") {
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("aac")) return "aac";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}

function ProfileModal({ token, user, onClose, onSaved }) {
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || "");
  const [avatarFile, setAvatarFile] = useState(null);
  const [error, setError] = useState("");

  async function chooseFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarUrl(await fileToDataUrl(file));
  }

  async function save(event) {
    event.preventDefault();
    setError("");
    if (!avatarFile) {
      setError("Escolha uma imagem antes de salvar.");
      return;
    }
    try {
      const body = new FormData();
      body.append("avatar", avatarFile);
      const data = await api("/api/me/avatar", {
        method: "PATCH",
        headers: authHeaders(token),
        body
      });
      onSaved(data.user);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="group-modal" onSubmit={save}>
        <header>
          <h2>Foto do usuário</h2>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="avatar-preview">{avatarUrl ? <img src={avatarUrl} alt="" /> : initials(user.displayName)}</div>
        <label>
          Escolher imagem
          <input type="file" accept="image/*" onChange={chooseFile} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary group-submit">Salvar foto</button>
      </form>
    </div>
  );
}

function UnifiedList({ token, users, onlineIds, conversations, groups, query, activeId, unread, onOpenConversation, onCreated, onGroupsChanged }) {
  const [view, setView] = useState("people");
  const normalizedQuery = query.trim().toLowerCase();
  const visibleUsers = normalizedQuery
    ? users.filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(normalizedQuery))
    : users;
  const visibleGroups = normalizedQuery
    ? groups.filter((group) => `${group.title || ""} ${group.lastMessage || ""}`.toLowerCase().includes(normalizedQuery))
    : groups;
  const conversationByTitle = new Map(
    conversations.map((conversation) => [conversation.title || "Conversa direta", conversation])
  );

  async function openDirect(userId) {
    const data = await api("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ type: "direct", directUserId: userId })
    });
    onCreated(data.conversation);
  }

  return (
    <section className="unified-list">
      <div className="list-switch">
        <button className={view === "people" ? "active" : ""} onClick={() => setView("people")}>Pessoas</button>
        <button className={view === "groups" ? "active" : ""} onClick={() => setView("groups")}>Grupos</button>
      </div>
      <div className="list-stack">
        {view === "people" && visibleUsers.length === 0 && <p className="empty-list">Nenhum usuário encontrado.</p>}
        {view === "people" && visibleUsers.map((user) => (
          <button className={`list-item ${conversationByTitle.get(user.displayName)?.id === activeId ? "active" : ""}`} key={`user:${user.id}`} onClick={() => openDirect(user.id)}>
            <Avatar user={user} />
            <span>
              <strong>{user.displayName}</strong>
              <small><i className={onlineIds.has(user.id) ? "dot on" : "dot"} />{conversationByTitle.get(user.displayName)?.lastMessage || (onlineIds.has(user.id) ? "online" : "offline")}</small>
            </span>
            {unread[conversationByTitle.get(user.displayName)?.id] > 0 && <em>{unread[conversationByTitle.get(user.displayName)?.id]}</em>}
          </button>
        ))}
        {view === "groups" && visibleGroups.length === 0 && <p className="empty-list">Nenhum grupo encontrado.</p>}
        {view === "groups" && visibleGroups.map((conversation) => (
          <button className={`list-item ${activeId === conversation.id ? "active" : ""}`} key={`conversation:${conversation.id}`} onClick={() => conversation.isMember && onOpenConversation(conversation.id)}>
            <Avatar conversation={conversation} />
            <span>
              <strong>{conversation.title || "Grupo"}</strong>
              <small>
                {conversation.pendingRequestCount > 0
                  ? `${conversation.pendingRequestCount} solicitação(ões) pendente(s)`
                  : conversation.isMember ? conversation.lastMessage || "Sem mensagens" : conversation.requestStatus === "pending" ? "solicitação pendente" : "grupo privado"}
              </small>
            </span>
            {conversation.isMember
              ? conversation.pendingRequestCount > 0 ? <em className="request-badge">{conversation.pendingRequestCount}</em> : unread[conversation.id] > 0 ? <em>{unread[conversation.id]}</em> : <em>GRP</em>
              : <em onClick={(event) => {
                  event.stopPropagation();
                  api(`/api/groups/${conversation.id}/join-requests`, {
                    method: "POST",
                    headers: authHeaders(token)
                  }).then(() => onGroupsChanged((current) => current.map((group) => group.id === conversation.id ? { ...group, requestStatus: "pending" } : group)));
                }}>{conversation.requestStatus === "pending" ? "PEND" : "ENTRAR"}</em>}
          </button>
        ))}
      </div>
    </section>
  );
}

function GroupModal({ token, users, onClose, onCreated }) {
  const [title, setTitle] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarFile, setAvatarFile] = useState(null);
  const [memberIds, setMemberIds] = useState([]);
  const [error, setError] = useState("");

  function toggleMember(id) {
    setMemberIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function createGroup(event) {
    event.preventDefault();
    if (!title.trim() || memberIds.length === 0) return;
    setError("");
    try {
      let uploadedAvatarUrl = "";
      if (avatarFile) {
        const avatarBody = new FormData();
        avatarBody.append("avatar", avatarFile);
        const uploaded = await api("/api/avatars", {
          method: "POST",
          headers: authHeaders(token),
          body: avatarBody
        });
        uploadedAvatarUrl = uploaded.avatarUrl;
      }
      const data = await api("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify({ type: "group", title, avatarUrl: uploadedAvatarUrl, memberIds })
      });
      onCreated(data.conversation);
    } catch (err) {
      setError(err.message);
    }
  }

  async function chooseGroupPhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarUrl(await fileToDataUrl(file));
  }

  return (
    <div className="modal-backdrop">
      <form className="group-modal" onSubmit={createGroup}>
        <header>
          <h2>Novo grupo</h2>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </header>
        <label>
          Nome do grupo
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Digite o nome" />
        </label>
        <label>
          Foto do grupo
          <input type="file" accept="image/*" onChange={chooseGroupPhoto} />
        </label>
        <div className="avatar-preview">{avatarUrl ? <img src={avatarUrl} alt="" /> : initials(title || "Grupo")}</div>
        <div className="member-picker">
          <span>Membros</span>
          {users.map((user) => (
            <label key={user.id} className="member-option">
              <input type="checkbox" checked={memberIds.includes(user.id)} onChange={() => toggleMember(user.id)} />
              <span className="avatar">{initials(user.displayName)}</span>
              <strong>{user.displayName}</strong>
              <em>membro</em>
            </label>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        <button className="primary group-submit" disabled={!title.trim() || memberIds.length === 0}>Criar grupo</button>
      </form>
    </div>
  );
}

function ChatPanel({ token, socket, currentUser, conversation, messages, users, onlineIds, onFloat, onBack }) {
  const [content, setContent] = useState("");
  const [files, setFiles] = useState([]);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [call, setCall] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState("");
  const [recordingError, setRecordingError] = useState("");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioDraft, setAudioDraft] = useState(null);
  const [pasteNotice, setPasteNotice] = useState("");
  const [uploading, setUploading] = useState(false);
  const [joinRequests, setJoinRequests] = useState([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const fileRef = useRef(null);
  const recorderRef = useRef(null);
  const recordingTimerRef = useRef(null);
  const recordingSecondsRef = useRef(0);
  const audioChunksRef = useRef([]);
  const directPeer = conversation?.type === "direct"
    ? conversation.members.find((member) => member.id !== currentUser.id) || conversation.members[0]
    : null;

  useEffect(() => {
    if (!conversation || conversation.type !== "group" || conversation.createdBy !== currentUser.id) {
      setJoinRequests([]);
      return;
    }
    api(`/api/groups/${conversation.id}/join-requests`, { headers: authHeaders(token) })
      .then((data) => setJoinRequests(data.requests))
      .catch(() => setJoinRequests([]));
  }, [conversation?.id, conversation?.type, conversation?.createdBy, currentUser.id, token]);

  useEffect(() => () => {
    clearInterval(recordingTimerRef.current);
    recorderRef.current?.stream?.getTracks().forEach((track) => track.stop());
    if (audioDraft?.url) URL.revokeObjectURL(audioDraft.url);
  }, [audioDraft?.url]);

  if (!conversation) {
    return (
      <section className="empty-state">
        <div>
          <h2>VyChat Small</h2>
          <p>Selecione uma pessoa ou grupo para iniciar uma conversa.</p>
        </div>
      </section>
    );
  }

  async function send(event) {
    event.preventDefault();
    if (uploading) return;
    if (!content.trim() && files.length === 0 && !audioDraft) return;
    if (editing) {
      setUploading(true);
      try {
        await api(`/api/messages/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...authHeaders(token) },
          body: JSON.stringify({ content })
        });
        setEditing(null);
        setContent("");
      } finally {
        setUploading(false);
      }
      return;
    }
    const body = new FormData();
    body.append("content", content);
    if (replyTo) body.append("replyToMessageId", replyTo.id);
    files.forEach((file) => body.append("attachments", file));
    if (audioDraft?.file) body.append("attachments", audioDraft.file);
    setUploading(true);
    try {
      await api(`/api/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: authHeaders(token),
        body
      });
      setContent("");
      setFiles([]);
      setReplyTo(null);
      clearAudioDraft();
      if (fileRef.current) fileRef.current.value = "";
    } finally {
      setUploading(false);
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.requestData?.();
      recorderRef.current?.stop();
      return;
    }
    setRecordingError("");
    setRecordingStatus("requesting");
    clearAudioDraft();
    if (!navigator.mediaDevices?.getUserMedia) {
      setRecordingStatus("");
      setRecordingError("Gravação de áudio não suportada neste navegador.");
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const { recorder, mimeType } = createAudioRecorder(stream);
      recorder.stream = stream;
      audioChunksRef.current = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setRecording(false);
        setRecordingStatus("");
        setRecordingError("Falha ao gravar áudio no navegador.");
      };
      recorder.onstop = () => {
        setRecording(false);
        setRecordingStatus("");
        clearInterval(recordingTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        if (audioChunksRef.current.length === 0) {
          setRecordingError("Nenhum áudio foi capturado. Verifique o microfone.");
          setRecordingSeconds(0);
          recordingSecondsRef.current = 0;
          return;
        }
        const type = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type });
        const file = new File([blob], `audio-${Date.now()}.${audioExtension(type)}`, { type: blob.type });
        setAudioDraft({ file, url: URL.createObjectURL(blob), seconds: recordingSecondsRef.current || 1 });
        setRecordingSeconds(0);
        recordingSecondsRef.current = 0;
      };
      recorder.start(1000);
      setRecordingSeconds(0);
      recordingSecondsRef.current = 0;
      recordingTimerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
      setRecording(true);
      setRecordingStatus("recording");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      setRecording(false);
      setRecordingStatus("");
      const detail = error?.name || error?.message;
      setRecordingError(error?.name === "NotAllowedError"
        ? "Permissão do microfone negada."
        : `Não foi possível acessar o microfone${detail ? ` (${detail})` : ""}.`);
    }
  }

  function removeFile(index) {
    setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (fileRef.current) fileRef.current.value = "";
  }

  function handlePaste(event) {
    if (uploading || recording) return;
    const pastedFiles = filesFromClipboard(event.clipboardData);
    if (pastedFiles.length === 0) return;
    event.preventDefault();
    setFiles((current) => [...current, ...pastedFiles]);
    setPasteNotice(`${pastedFiles.length} arquivo(s) colado(s)`);
    window.setTimeout(() => setPasteNotice(""), 2500);
  }

  function clearAudioDraft() {
    setAudioDraft((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
  }

  function clearComposer() {
    setReplyTo(null);
    setEditing(null);
    setFiles([]);
    setContent("");
    setPasteNotice("");
    setRecordingError("");
    setRecordingStatus("");
    clearAudioDraft();
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <section className="chat" onPaste={handlePaste}>
      <header className="chat-header">
        <button className="mobile-back" title="Voltar para conversas" onClick={onBack}><ArrowLeft size={21} /></button>
        <Avatar user={directPeer} conversation={conversation} size="chat-avatar" />
        <div>
          <h2>{conversation.type === "direct" ? directPeer?.displayName || "Conversa direta" : conversation.title || "Grupo"}</h2>
          <p>{conversation.members
            .filter((member) => conversation.type === "group" || member.id !== currentUser.id)
            .map((member) => (
              <span key={member.id}>
                <i className={onlineIds.has(member.id) ? "dot on" : "dot"} />
                {member.displayName}{conversation.type === "group" ? ` · ${member.id === conversation.createdBy ? "admin" : "membro"}` : ""}
              </span>
            ))}</p>
        </div>
        <div className="header-actions">
          <button title="Pesquisar mensagens" onClick={() => setMessageSearchOpen(true)}><Search size={18} /></button>
          {conversation.type === "direct" && (
            <VoiceCall socket={socket} currentUser={currentUser} conversation={conversation} users={users} call={call} setCall={setCall} />
          )}
          {conversation.type === "group" && conversation.members.some((member) => member.id === currentUser.id && member.groupRole === "admin") && (
            <button title="Configurações do grupo" onClick={() => setSettingsOpen(true)}><Settings size={18} /></button>
          )}
        </div>
      </header>
      <div className="messages">
        {joinRequests.length > 0 && (
          <div className="join-requests">
            <strong>{joinRequests.length} solicitação(ões) de entrada</strong>
            {joinRequests.map((request) => (
              <div key={request.id}>
                <Avatar user={request.user} />
                <span>{request.user.displayName}</span>
                <button onClick={() => decideJoinRequest(token, request.id, true, setJoinRequests)}>Aprovar</button>
                <button onClick={() => decideJoinRequest(token, request.id, false, setJoinRequests)}>Recusar</button>
              </div>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            token={token}
            mine={message.senderId === currentUser.id}
            onReply={setReplyTo}
            onEdit={(item) => {
              setEditing(item);
              setContent(item.content);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextMenu({ x: event.clientX, y: event.clientY, message });
            }}
          />
        ))}
      </div>
      {(replyTo || editing || files.length > 0 || audioDraft || recording || recordingStatus || recordingError || pasteNotice || uploading) && (
        <div className="composer-context">
          <div className="composer-meta">
            {uploading && <span className="uploading-indicator">Enviando arquivo...</span>}
            {pasteNotice && <span className="paste-indicator">{pasteNotice}</span>}
            {recordingStatus === "requesting" && <span className="recording-indicator"><i /> Solicitando microfone...</span>}
            {recording && <span className="recording-indicator"><i /> Gravando áudio {formatDuration(recordingSeconds)}</span>}
            {recordingError && <span className="recording-error">{recordingError}</span>}
            {audioDraft && (
              <span className="audio-draft">
                Áudio gravado {formatDuration(audioDraft.seconds)}
                <audio src={audioDraft.url} controls />
                <button type="button" title="Apagar áudio" onClick={clearAudioDraft}>Apagar</button>
              </span>
            )}
            {replyTo && <span>Respondendo {replyTo.senderName}: {replyTo.content || "anexo"}</span>}
            {editing && <span>Editando mensagem</span>}
            {files.length > 0 && (
              <div className="attachment-drafts">
                {files.map((file, index) => (
                  <span key={`${file.name}-${index}`}>
                    {file.name}
                    <button type="button" title="Remover anexo" onClick={() => removeFile(index)}><X size={14} /></button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <button type="button" onClick={clearComposer}>Limpar</button>
        </div>
      )}
      <form className="composer" onSubmit={send}>
        <input ref={fileRef} type="file" multiple onChange={(event) => setFiles([...event.target.files])} hidden />
        <button type="button" title="Anexar" disabled={uploading || recording} onClick={() => fileRef.current?.click()}><Paperclip size={20} /></button>
        <input value={content} disabled={uploading || recording} onChange={(event) => setContent(event.target.value)} placeholder={recording ? "Gravando áudio..." : "Digite uma mensagem"} />
        <button className={recording || recordingStatus === "requesting" ? "recording-button" : ""} type="button" title={recording ? "Parar gravação" : "Gravar áudio"} disabled={uploading || recordingStatus === "requesting"} onClick={toggleRecording}><Mic size={18} /></button>
        <button className="primary icon" title="Enviar" disabled={uploading || recording}>{uploading ? "..." : <Send size={18} />}</button>
      </form>
      {settingsOpen && (
        <GroupSettingsModal
          token={token}
          conversation={conversation}
          onClose={() => setSettingsOpen(false)}
          onUpdated={(next) => {
            setSettingsOpen(false);
            window.location.reload();
          }}
          onDeleted={() => {
            setSettingsOpen(false);
            onBack();
          }}
        />
      )}
      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          message={contextMenu.message}
          mine={contextMenu.message.senderId === currentUser.id}
          onClose={() => setContextMenu(null)}
          onReply={() => {
            setReplyTo(contextMenu.message);
            setContextMenu(null);
          }}
          onEdit={() => {
            if (contextMenu.message.senderId === currentUser.id) {
              setEditing(contextMenu.message);
              setContent(contextMenu.message.content);
            }
            setContextMenu(null);
          }}
          onCopy={() => {
            navigator.clipboard?.writeText(contextMenu.message.content || "");
            setContextMenu(null);
          }}
        />
      )}
      {messageSearchOpen && (
        <MessageSearchPanel
          query={messageSearch}
          setQuery={setMessageSearch}
          messages={messages}
          onClose={() => setMessageSearchOpen(false)}
        />
      )}
    </section>
  );
}

function MessageSearchPanel({ query, setQuery, messages, onClose }) {
  const normalizedQuery = query.trim().toLowerCase();
  const results = normalizedQuery
    ? messages.filter((message) =>
        `${message.senderName || ""} ${message.content || ""} ${message.attachments?.map((file) => file.originalName).join(" ") || ""}`
          .toLowerCase()
          .includes(normalizedQuery)
      )
    : [];

  return (
    <aside className="message-search-panel">
      <header>
        <button onClick={onClose}><X size={18} /></button>
        <strong>Pesquisar mensagens</strong>
      </header>
      <div className="message-search-input">
        <Search size={17} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} autoFocus placeholder="Pesquisar nesta conversa" />
      </div>
      <div className="message-search-results">
        {!normalizedQuery && <p>Digite para procurar no histórico da conversa.</p>}
        {normalizedQuery && results.length === 0 && <p>Nenhuma mensagem encontrada.</p>}
        {results.map((message) => (
          <button key={message.id} onClick={() => document.querySelector(`[data-message-id="${message.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            <strong>{message.senderName}</strong>
            <span>{message.content || "Anexo"}</span>
            <small>{new Date(message.createdAt).toLocaleString()}</small>
          </button>
        ))}
      </div>
    </aside>
  );
}

function MessageContextMenu({ x, y, mine, onClose, onReply, onEdit, onCopy }) {
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [onClose]);

  return (
    <div className="message-context-menu" style={{ left: x, top: y }} onClick={(event) => event.stopPropagation()}>
      <button onClick={onReply}>Responder</button>
      {mine && <button onClick={onEdit}>Editar</button>}
      <button onClick={onCopy}>Copiar</button>
    </div>
  );
}

function GroupSettingsModal({ token, conversation, onClose, onUpdated, onDeleted }) {
  const [title, setTitle] = useState(conversation.title || "");
  const [avatarUrl, setAvatarUrl] = useState(conversation.avatarUrl || "");
  const [avatarFile, setAvatarFile] = useState(null);
  const [members, setMembers] = useState(conversation.members || []);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selectedUser, setSelectedUser] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/api/groups/${conversation.id}/settings`, { headers: authHeaders(token) })
      .then((data) => {
        setMembers(data.conversation.members);
        setAvailableUsers(data.availableUsers);
        setRequests(data.requests);
      })
      .catch((err) => setError(err.message));
  }, [conversation.id, token]);

  async function choosePhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarUrl(await fileToDataUrl(file));
  }

  async function saveGroup(event) {
    event.preventDefault();
    setError("");
    try {
      let uploadedAvatarUrl = avatarUrl;
      if (avatarFile) {
        const body = new FormData();
        body.append("avatar", avatarFile);
        const uploaded = await api("/api/avatars", { method: "POST", headers: authHeaders(token), body });
        uploadedAvatarUrl = uploaded.avatarUrl;
      }
      const data = await api(`/api/groups/${conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify({ title, avatarUrl: uploadedAvatarUrl })
      });
      onUpdated(data.conversation);
    } catch (err) {
      setError(err.message);
    }
  }

  async function addMember() {
    if (!selectedUser) return;
    const data = await api(`/api/groups/${conversation.id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ userId: selectedUser })
    });
    setMembers(data.conversation.members);
    setAvailableUsers((current) => current.filter((user) => user.id !== selectedUser));
    setSelectedUser("");
  }

  async function setRole(userId, role) {
    const data = await api(`/api/groups/${conversation.id}/members/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ role })
    });
    setMembers(data.conversation.members);
  }

  async function decide(requestId, approve) {
    await decideJoinRequest(token, requestId, approve, setRequests);
    const data = await api(`/api/groups/${conversation.id}/settings`, { headers: authHeaders(token) });
    setMembers(data.conversation.members);
    setAvailableUsers(data.availableUsers);
  }

  async function deleteCurrentGroup() {
    if (!window.confirm(`Apagar o grupo ${conversation.title || "sem nome"}? Essa ação remove mensagens e anexos do grupo.`)) return;
    setError("");
    try {
      await api(`/api/groups/${conversation.id}`, {
        method: "DELETE",
        headers: authHeaders(token)
      });
      onDeleted?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="group-modal settings-modal" onSubmit={saveGroup}>
        <header>
          <h2>Configurações do grupo</h2>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </header>
        <label>
          Nome do grupo
          <input value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          Foto do grupo
          <input type="file" accept="image/*" onChange={choosePhoto} />
        </label>
        <div className="avatar-preview">{avatarUrl ? <img src={avatarUrl} alt="" /> : initials(title || "Grupo")}</div>
        <section className="settings-section">
          <strong>Adicionar pessoas</strong>
          <div className="settings-row">
            <select value={selectedUser} onChange={(event) => setSelectedUser(event.target.value)}>
              <option value="">Selecionar usuário</option>
              {availableUsers.map((user) => <option key={user.id} value={user.id}>{user.displayName}</option>)}
            </select>
            <button type="button" onClick={addMember}>Adicionar</button>
          </div>
        </section>
        {requests.length > 0 && (
          <section className="settings-section">
            <strong>Solicitações</strong>
            {requests.map((request) => (
              <div className="settings-row" key={request.id}>
                <span>{request.user.displayName}</span>
                <button type="button" onClick={() => decide(request.id, true)}>Aprovar</button>
                <button type="button" onClick={() => decide(request.id, false)}>Recusar</button>
              </div>
            ))}
          </section>
        )}
        <section className="settings-section">
          <strong>Membros</strong>
          {members.map((member) => (
            <div className="settings-row" key={member.id}>
              <span>{member.displayName}</span>
              <em>{member.groupRole === "admin" ? "admin" : "membro"}</em>
              <button type="button" onClick={() => setRole(member.id, member.groupRole === "admin" ? "member" : "admin")}>
                {member.groupRole === "admin" ? "Rebaixar" : "Tornar admin"}
              </button>
            </div>
          ))}
        </section>
        <section className="settings-section danger-section">
          <strong>Zona de risco</strong>
          <button className="danger-button" type="button" onClick={deleteCurrentGroup}>Apagar grupo</button>
        </section>
        {error && <p className="error">{error}</p>}
        <button className="primary group-submit">Salvar alterações</button>
      </form>
    </div>
  );
}

function MessageBubble({ message, token, mine, onReply, onEdit, onContextMenu }) {
  return (
    <article className={`message ${mine ? "mine" : ""}`} data-message-id={message.id} onContextMenu={onContextMenu}>
      <div className="message-actions">
        <button title="Responder" onClick={() => onReply(message)}><Reply size={15} /></button>
        {mine && <button title="Editar" onClick={() => onEdit(message)}><Edit3 size={15} /></button>}
      </div>
      <strong>{message.senderName}</strong>
      {message.replyTo && (
        <blockquote>{message.replyTo.missing ? "Mensagem original indisponível" : `${message.replyTo.senderName}: ${message.replyTo.content || "anexo"}`}</blockquote>
      )}
      {message.content && <p>{message.content}</p>}
      {message.attachments?.map((file) => <Attachment key={file.id} file={file} token={token} />)}
      <small className="message-time">{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} {message.editedAt && "· editada"}</small>
    </article>
  );
}

function Attachment({ file, token }) {
  const icon = file.mimeType.startsWith("image/") ? <Image size={16} /> : file.mimeType.startsWith("video/") ? <Video size={16} /> : <FileDown size={16} />;
  const secureUrl = `${file.url}?token=${encodeURIComponent(token)}`;
  const isPreviewMedia = file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/") || file.mimeType.startsWith("audio/");
  return (
    <div className="attachment">
      {file.mimeType.startsWith("image/") && <img src={secureUrl} alt={file.originalName} />}
      {file.mimeType.startsWith("video/") && <video src={secureUrl} controls />}
      {file.mimeType.startsWith("audio/") && <audio src={secureUrl} controls />}
      {!isPreviewMedia && <a href={secureUrl} download>{icon}{file.originalName}</a>}
      {isPreviewMedia && <a className="download-only" href={secureUrl} download>Baixar</a>}
    </div>
  );
}

function VoiceCall({ socket, currentUser, conversation, users, call, setCall }) {
  const pcRef = useRef(null);
  const streamRef = useRef(null);
  const remoteAudio = useRef(null);
  const pendingIceRef = useRef([]);
  const target = conversation.members.find((member) => member.id !== currentUser.id);

  useEffect(() => {
    if (!socket) return;
    socket.on("call:offer", ({ fromUser, offer }) => {
      if (fromUser.id !== target?.id) return;
      setCall({ incoming: true, peer: fromUser, offer });
    });
    socket.on("call:answer", async ({ answer }) => pcRef.current?.setRemoteDescription(answer));
    socket.on("call:ice-candidate", async ({ candidate }) => {
      if (!candidate) return;
      if (pcRef.current) {
        await pcRef.current.addIceCandidate(candidate);
      } else {
        pendingIceRef.current.push(candidate);
      }
    });
    socket.on("call:end", () => cleanup(false));
    return () => {
      socket.off("call:offer");
      socket.off("call:answer");
      socket.off("call:ice-candidate");
      socket.off("call:end");
    };
  }, [socket, conversation.id, target?.id]);

  async function start() {
    if (!target) return;
    const pc = await createPeer(socket, target.id, remoteAudio, streamRef);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("call:offer", { toUserId: target.id, conversationId: conversation.id, offer });
    pcRef.current = pc;
    setCall({ active: true, peer: target });
  }

  async function accept() {
    if (!call?.incoming || !call.peer || !call.offer) return;
    const pc = await createPeer(socket, call.peer.id, remoteAudio, streamRef);
    await pc.setRemoteDescription(call.offer);
    for (const candidate of pendingIceRef.current) {
      await pc.addIceCandidate(candidate);
    }
    pendingIceRef.current = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("call:answer", { toUserId: call.peer.id, answer });
    pcRef.current = pc;
    setCall({ active: true, peer: call.peer });
  }

  function reject() {
    if (call?.peer) socket?.emit("call:end", { toUserId: call.peer.id });
    cleanup(false);
  }

  function cleanup(notify = true) {
    if (notify && call?.peer) socket?.emit("call:end", { toUserId: call.peer.id });
    pcRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    pcRef.current = null;
    streamRef.current = null;
    pendingIceRef.current = [];
    setCall(null);
  }

  return (
    <>
      <audio ref={remoteAudio} autoPlay />
      {call?.incoming && (
        <div className="incoming-call">
          <span>{call.peer.displayName} está ligando</span>
          <button className="call-accept" title="Aceitar ligação" onClick={accept}><Phone size={18} /></button>
          <button className="call-decline" title="Recusar ligação" onClick={reject}><PhoneOff size={18} /></button>
        </div>
      )}
      {call?.active ? (
        <button title="Encerrar chamada" onClick={() => cleanup(true)}><PhoneOff size={18} /></button>
      ) : (
        <button title="Chamada de voz" onClick={start} disabled={call?.incoming}><Phone size={18} /></button>
      )}
    </>
  );
}

async function createPeer(socket, toUserId, remoteAudio, streamRef) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  streamRef.current = stream;
  stream.getTracks().forEach((track) => pc.addTrack(track, stream));
  pc.onicecandidate = (event) => {
    if (event.candidate) socket.emit("call:ice-candidate", { toUserId, candidate: event.candidate });
  };
  pc.ontrack = (event) => {
    if (remoteAudio.current) remoteAudio.current.srcObject = event.streams[0];
  };
  return pc;
}

async function decideJoinRequest(token, requestId, approve, setJoinRequests) {
  await api(`/api/groups/join-requests/${requestId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders(token) },
    body: JSON.stringify({ approve })
  });
  setJoinRequests((current) => current.filter((request) => request.id !== requestId));
}

function FloatingChat({ conversation, onClose }) {
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  return (
    <section className={`floating ${minimized ? "minimized" : ""} ${maximized ? "maximized" : ""}`}>
      <header>
        <strong>{conversation.title || "Conversa destacada"}</strong>
        <button onClick={() => setMinimized(!minimized)}><Minimize2 size={15} /></button>
        <button onClick={() => setMaximized(!maximized)}><Maximize2 size={15} /></button>
        <button onClick={onClose}><X size={15} /></button>
      </header>
      {!minimized && <div className="floating-body">Janela destacada da conversa. Use a área principal para enviar novas mensagens.</div>}
    </section>
  );
}

function useStoredSession(key) {
  const [session, setSessionState] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  });
  const setSession = (next) => {
    setSessionState(next);
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
  };
  return [session, setSession];
}

async function refreshBase(token, setUsers, setConversations, setGroups, setActiveId) {
  const [usersData, conversationsData] = await Promise.all([
    api("/api/users", { headers: authHeaders(token) }),
    api("/api/conversations", { headers: authHeaders(token) })
  ]);
  setUsers(usersData.users);
  setConversations(conversationsData.conversations);
  setGroups(conversationsData.groups || []);
}

createRoot(document.getElementById("root")).render(isAdminPort ? <AdminApp /> : <ChatApp />);
