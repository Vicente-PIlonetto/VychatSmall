import React, { useEffect, useMemo, useState } from "react";
import { Copy, HardDrive, KeyRound, Link2, LogOut, Moon, Plus, Power, Search, Sun, Trash2, UserPlus } from "lucide-react";
import { fileSize } from "../lib/format.js";
import { api, useStoredSession } from "../lib/api.js";
import { usePrefs } from "../lib/prefs.js";
import { lastSeenLabel } from "../lib/format.js";
import { Avatar, Dialog, IconButton, Spinner, Toasts, useToasts } from "../ui/index.jsx";
import Login, { Logo } from "../chat/Login.jsx";
import Usage from "./Usage.jsx";

const EMPTY = { username: "", displayName: "", password: "", role: "user" };

export default function AdminApp() {
  const [session, setSession] = useStoredSession("chat_admin_session");
  const [users, setUsers] = useState(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [prefs, setPrefs] = usePrefs();
  const [toasts, toast] = useToasts();
  const [tab, setTab] = useState("accounts");


  useEffect(() => {
    document.title = "VyChat · Admin";
    if (!session) return;
    api("/api/admin/users", { token: session.token })
      .then((data) => setUsers(data.users))
      .catch(() => setSession(null));
  }, [session]);

  const visible = useMemo(() => (users || []).filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(query.trim().toLowerCase())), [users, query]);

  if (!session) return <Login admin onLogin={setSession} />;

  async function patchUser(user, payload, message) {
    try {
      const data = await api(`/api/admin/users/${user.id}`, { token: session.token, method: "PATCH", json: payload });
      setUsers((current) => current.map((item) => (item.id === user.id ? data.user : item)));
      if (message) toast(message);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const activeCount = (users || []).filter((user) => user.active).length;

  return (
    <main className="admin">
      <header className="admin-top">
        <div className="admin-brand">
          <Logo size={32} />
          <div>
            <strong>VyChat</strong>
            <small>Administração</small>
          </div>
        </div>
        <div className="admin-top-actions">
          <IconButton label={prefs.theme === "light" ? "Tema preto" : "Tema claro"} onClick={() => setPrefs({ theme: prefs.theme === "light" ? "oled" : "light" })}>
            {prefs.theme === "light" ? <Moon size={19} /> : <Sun size={19} />}
          </IconButton>
          <button className="btn ghost" onClick={() => setSession(null)}><LogOut size={16} /> Sair</button>
        </div>
      </header>

      <nav className="admin-tabs">
        {[["accounts", "Contas"], ["usage", "Uso"], ["invites", "Convites"], ["audit", "Registro"], ["storage", "Armazenamento"]].map(([id, label]) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      {tab === "invites" && <Invites token={session.token} toast={toast} />}
      {tab === "audit" && <Audit token={session.token} />}
      {tab === "storage" && <Storage token={session.token} />}
      {tab === "usage" && <Usage token={session.token} onStorage={() => setTab("storage")} />}

      {tab === "accounts" && <section className="admin-body">
        <div className="admin-head">
          <div>
            <h1>Contas</h1>
            <p>{users ? `${activeCount} ativas de ${users.length}` : "Carregando…"}</p>
          </div>
          <div className="admin-tools">
            <label className="search-field">
              <Search size={17} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar conta" />
            </label>
            <button className="btn primary" onClick={() => setCreating(true)}><UserPlus size={17} /> Nova conta</button>
          </div>
        </div>

        {!users ? <div className="center-pad"><Spinner size={26} /></div> : (
          <div className="admin-table" role="table">
            <div className="admin-row head" role="row">
              <span>Pessoa</span><span>Função</span><span>Situação</span><span />
            </div>
            {visible.map((user) => (
              <div key={user.id} className={`admin-row ${user.active ? "" : "inactive"}`} role="row">
                <span className="admin-person">
                  <Avatar src={user.avatarUrl} name={user.displayName} size={38} />
                  <span>
                    <strong>{user.displayName}</strong>
                    <small>@{user.username}</small>
                  </span>
                </span>
                <span>
                  <select value={user.role} onChange={(event) => patchUser(user, { role: event.target.value }, "Função atualizada.")} aria-label="Função">
                    <option value="user">Usuário</option>
                    <option value="admin">Admin</option>
                  </select>
                </span>
                <span className="admin-status">
                  <i className={user.active ? "on" : ""} />
                  {user.active ? (user.lastSeenAt ? lastSeenLabel(user.lastSeenAt).replace("visto por último", "visto") : "Ativa") : "Desativada"}
                </span>
                <span className="admin-actions">
                  <IconButton label="Trocar senha" onClick={() => setResetting(user)}><KeyRound size={18} /></IconButton>
                  <IconButton label={user.active ? "Desativar" : "Reativar"} onClick={() => patchUser(user, { active: !user.active }, user.active ? "Conta desativada." : "Conta reativada.")}>
                    <Power size={18} />
                  </IconButton>
                  <IconButton label="Apagar conta" className="danger" onClick={() => setRemoving(user)}><Trash2 size={18} /></IconButton>
                </span>
              </div>
            ))}
            {visible.length === 0 && <p className="list-empty">Nenhuma conta encontrada.</p>}
          </div>
        )}
      </section>}

      {creating && (
        <CreateDialog
          token={session.token}
          onClose={() => setCreating(false)}
          onCreated={(user) => {
            setUsers((current) => [...current, user].sort((a, b) => a.displayName.localeCompare(b.displayName)));
            setCreating(false);
            toast(`Conta de ${user.displayName} criada.`);
          }}
        />
      )}

      {resetting && (
        <PasswordDialog
          user={resetting}
          onClose={() => setResetting(null)}
          onSave={async (password) => {
            await patchUser(resetting, { password }, "Senha alterada.");
            setResetting(null);
          }}
        />
      )}

      {removing && (
        <Dialog title={`Apagar a conta de ${removing.displayName}?`} onClose={() => setRemoving(null)} actions={<>
          <button className="btn ghost" onClick={() => setRemoving(null)}>Cancelar</button>
          <button className="btn danger" onClick={async () => {
            try {
              await api(`/api/admin/users/${removing.id}`, { token: session.token, method: "DELETE" });
              setUsers((current) => current.filter((item) => item.id !== removing.id));
              toast("Conta apagada.");
            } catch (error) {
              toast(error.message, "error");
            }
            setRemoving(null);
          }}>Apagar conta</button>
        </>}>
          <p>As conversas individuais dessa pessoa e os arquivos delas são apagados. Mensagens em grupos ficam como “Usuário removido”.</p>
        </Dialog>
      )}
      <Toasts items={toasts} />
    </main>
  );
}

function CreateDialog({ token, onClose, onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  async function submit(event) {
    event.preventDefault();
    if (!form.username.trim() || form.password.length < 6) {
      setError("Informe o usuário e uma senha com pelo menos 6 caracteres.");
      return;
    }
    setBusy(true);
    try {
      const data = await api("/api/admin/users", { token, method: "POST", json: form });
      onCreated(data.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Nova conta" onClose={onClose}>
      <form className="form-stack" onSubmit={submit}>
        <label className="field"><span>Nome</span><input autoFocus value={form.displayName} onChange={set("displayName")} placeholder="Como aparece no chat" /></label>
        <label className="field"><span>Usuário</span><input value={form.username} onChange={set("username")} autoCapitalize="none" placeholder="usado para entrar" /></label>
        <label className="field"><span>Senha</span><input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" /></label>
        <label className="field"><span>Função</span>
          <select value={form.role} onChange={set("role")}>
            <option value="user">Usuário</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        {error && <p className="form-error">{error}</p>}
        <footer className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={busy}>{busy ? <Spinner /> : "Criar conta"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose, onSave }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog title={`Nova senha para ${user.displayName}`} onClose={onClose}>
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault();
        if (password.length < 6) return setError("Use pelo menos 6 caracteres.");
        onSave(password);
      }}>
        <label className="field"><span>Senha</span><input autoFocus type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></label>
        {error && <p className="form-error">{error}</p>}
        <footer className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary">Salvar senha</button>
        </footer>
      </form>
    </Dialog>
  );
}

const INVITE_STATUS = { active: "ativo", used: "usado", expired: "expirado", revoked: "revogado" };

function Invites({ token, toast }) {
  const [invites, setInvites] = useState(null);
  const [form, setForm] = useState({ note: "", maxUses: 1, days: 7, role: "user" });
  const [created, setCreated] = useState(null);
  const link = (invite) => `${window.location.origin}/convite/${invite.token}`;

  const load = () => api("/api/admin/invites", { token }).then((data) => setInvites(data.invites)).catch((error) => toast(error.message, "error"));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create(event) {
    event.preventDefault();
    try {
      const { invite } = await api("/api/admin/invites", { token, method: "POST", json: form });
      setCreated(invite);
      navigator.clipboard?.writeText(link(invite)).catch(() => {});
      load();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <section className="admin-body">
      <div className="admin-head"><div><h1>convites</h1><p>Mande o link e a pessoa cria a própria conta.</p></div></div>
      <form className="invite-form" onSubmit={create}>
        <label className="field"><span>Para quem (opcional)</span><input value={form.note} maxLength={80} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="ex.: equipe comercial" /></label>
        <label className="field"><span>Quantas contas</span><input type="number" min={1} max={100} value={form.maxUses} onChange={(event) => setForm({ ...form, maxUses: event.target.value })} /></label>
        <label className="field"><span>Válido por (dias)</span><input type="number" min={1} max={90} value={form.days} onChange={(event) => setForm({ ...form, days: event.target.value })} /></label>
        <label className="field"><span>Função</span>
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}><option value="user">Usuário</option><option value="admin">Admin</option></select>
        </label>
        <button className="btn primary"><Plus size={16} /> Gerar link</button>
      </form>
      {created && (
        <div className="invite-created">
          <Link2 size={18} />
          <code>{link(created)}</code>
          <button className="btn small primary" onClick={() => { navigator.clipboard?.writeText(link(created)); toast("Link copiado."); }}><Copy size={14} /> Copiar</button>
        </div>
      )}
      <div className="admin-table">
        <div className="admin-row head invite-row"><span>Convite</span><span>Usos</span><span>Validade</span><span>Situação</span><span /></div>
        {invites?.map((invite) => (
          <div key={invite.token} className={`admin-row invite-row ${invite.status !== "active" ? "inactive" : ""}`}>
            <span className="admin-person"><span><strong>{invite.note || "Convite"}</strong><small>{invite.role === "admin" ? "admin" : "usuário"} · …{invite.token.slice(-6)}</small></span></span>
            <span>{invite.uses}/{invite.maxUses}</span>
            <span>{new Date(invite.expiresAt).toLocaleDateString("pt-BR")}</span>
            <span className="admin-status"><i className={invite.status === "active" ? "on" : ""} />{INVITE_STATUS[invite.status]}</span>
            <span className="admin-actions">
              {invite.status === "active" && (
                <>
                  <IconButton label="Copiar link" onClick={() => { navigator.clipboard?.writeText(link(invite)); toast("Link copiado."); }}><Copy size={17} /></IconButton>
                  <IconButton label="Revogar" className="danger" onClick={async () => { await api(`/api/admin/invites/${invite.token}`, { token, method: "DELETE" }); load(); }}><Trash2 size={17} /></IconButton>
                </>
              )}
            </span>
          </div>
        ))}
        {invites?.length === 0 && <p className="list-empty">Nenhum convite ainda.</p>}
      </div>
    </section>
  );
}

function Audit({ token }) {
  const [entries, setEntries] = useState(null);
  useEffect(() => {
    api("/api/admin/audit", { token }).then((data) => setEntries(data.entries)).catch(() => setEntries([]));
  }, [token]);
  return (
    <section className="admin-body">
      <div className="admin-head"><div><h1>registro</h1><p>Últimas 200 ações feitas no painel.</p></div></div>
      {!entries && <div className="center-pad"><Spinner /></div>}
      <div className="admin-table">
        {entries?.map((entry) => (
          <div key={entry.id} className="audit-row">
            <time>{new Date(entry.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</time>
            <span><strong>{entry.adminName}</strong> {entry.action.toLowerCase()} {entry.target && <em>{entry.target}</em>}</span>
            {entry.details && <small>{entry.details}</small>}
          </div>
        ))}
        {entries?.length === 0 && <p className="list-empty">Nada registrado ainda.</p>}
      </div>
    </section>
  );
}

function Storage({ token }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    api("/api/admin/storage", { token }).then(setData).catch(() => {});
  }, [token]);
  if (!data) return <section className="admin-body"><div className="center-pad"><Spinner /></div></section>;
  const max = Math.max(1, ...data.byUser.map((row) => row.bytes));
  const used = data.disk ? data.disk.total - data.disk.free : 0;
  return (
    <section className="admin-body">
      <div className="admin-head"><div><h1>armazenamento</h1><p>Arquivos enviados nas conversas, fotos de perfil, figurinhas e banco de dados.</p></div></div>
      <div className="storage-cards">
        <div><HardDrive size={18} /><span>Arquivos</span><strong>{fileSize(data.uploadsBytes)}</strong></div>
        <div><span>Banco de dados</span><strong>{fileSize(data.databaseBytes)}</strong></div>
        {data.disk && (
          <div className="wide">
            <span>Disco do servidor</span>
            <strong>{fileSize(data.disk.free)} livres de {fileSize(data.disk.total)}</strong>
            <span className="goal-bar"><i style={{ width: `${(used / data.disk.total) * 100}%`, background: used / data.disk.total > 0.85 ? "var(--danger)" : undefined }} /></span>
          </div>
        )}
      </div>
      <h2 className="storage-title">por tipo</h2>
      <div className="storage-kinds">
        {data.byKind.map((row) => <div key={row.kind}><span>{row.kind}</span><strong>{fileSize(row.bytes)}</strong><small>{row.files} arquivos</small></div>)}
        {data.byKind.length === 0 && <p className="list-empty">Nenhum arquivo enviado ainda.</p>}
      </div>
      <h2 className="storage-title">por pessoa</h2>
      <div className="admin-table">
        {data.byUser.map((row) => (
          <div key={row.id} className="storage-row">
            <span className="admin-person"><Avatar name={row.displayName} size={32} tint={row.id} /><span><strong>{row.displayName}</strong><small>@{row.username} · {row.files} arquivos</small></span></span>
            <span className="goal-bar"><i style={{ width: `${(row.bytes / max) * 100}%` }} /></span>
            <strong>{fileSize(row.bytes)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
