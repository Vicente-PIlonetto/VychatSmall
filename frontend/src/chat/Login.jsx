import React, { useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { api } from "../lib/api.js";
import { Spinner } from "../ui/index.jsx";

// Mosaico de ladrilhos da tela de entrada: [largura, escurecimento].
const TILES = [["big", 0.18], ["", 0.32], ["", 0.1], ["wide", 0.26], ["", 0.05], ["", 0.38], ["wide", 0.14], ["", 0.22], ["", 0.3], ["big", 0.08], ["", 0.2], ["", 0.34], ["wide", 0.12]];

export default function Login({ admin = false, onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("Preencha usuário e senha.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const data = await api(admin ? "/api/admin/auth/login" : "/api/auth/login", {
        method: "POST",
        json: { username: username.trim(), password }
      });
      onLogin(data);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const form = (
    <form className={`login-card ${error ? "shake" : ""}`} onSubmit={submit} key={error || "form"}>
      <div className="login-brand">
        {admin ? <ShieldCheck size={44} strokeWidth={1.5} /> : <Logo size={48} />}
        <div>
          <h1>{admin ? "administração" : "vychat"}</h1>
          <p>{admin ? "Acesso restrito. Gerencie contas, senhas e permissões." : "Entre com a conta criada pelo administrador."}</p>
        </div>
      </div>
      {admin && (
        <p className="admin-warning"><TriangleAlert size={16} /> Esta área altera contas de todos os usuários.</p>
      )}
      <label className="field">
        <span>{admin ? "Usuário administrador" : "Usuário"}</span>
        <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" autoFocus />
      </label>
      <label className="field">
        <span>Senha</span>
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn primary block" disabled={busy}>{busy ? <Spinner /> : admin ? "Entrar no painel" : "Entrar"}</button>
      {admin && <a className="back-link" href="/">Ir para o chat</a>}
    </form>
  );

  if (admin) {
    return (
      <main className="login admin">
        {form}
        <div className="admin-art" aria-hidden="true">
          <ShieldCheck className="shield" size={96} strokeWidth={1} />
          <strong>painel do sistema</strong>
          <span>Contas, senhas e funções do VyChat. As conversas dos usuários não ficam visíveis aqui.</span>
        </div>
      </main>
    );
  }

  return (
    <main className="login">
      <div className="login-art" aria-hidden="true">
        {TILES.map(([size, dim], index) => (
          <span key={index} className={`tile ${size}`} style={{ "--d": dim, "--n": index }} />
        ))}
      </div>
      {form}
    </main>
  );
}

export function Logo({ size = 44 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" fill="var(--accent)" />
      <path d="M12 14h6.4l5.6 14.2L29.6 14H36l-9.4 21.4h-5.2L12 14Z" fill="#fff" />
    </svg>
  );
}
