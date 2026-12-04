import React, { useEffect, useMemo, useState } from "react";
import { KeyRound, LogOut, Moon, Power, Search, Sun, Trash2, UserPlus } from "lucide-react";
import { api, useStoredSession } from "../lib/api.js";
import { usePrefs } from "../lib/prefs.js";
import { lastSeenLabel } from "../lib/format.js";
import { Avatar, Dialog, IconButton, Spinner, Toasts, useToasts } from "../ui/index.jsx";
import Login, { Logo } from "../chat/Login.jsx";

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

      <section className="admin-body">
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
      </section>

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
