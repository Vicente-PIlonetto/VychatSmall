import React, { useState } from "react";
import { BarChart3, Link2, MessageCircle, MonitorUp, Phone, ShieldCheck, Smile, Timer, TriangleAlert, Users } from "lucide-react";
import { api } from "../lib/api.js";
import { Spinner } from "../ui/index.jsx";

// Mosaico de ladrilhos da tela de entrada: [largura, escurecimento].
// Ladrilhos da tela de entrada: cada um mostra um recurso do app.
const TILES = [
  ["big", 0.18, MessageCircle, "conversas"],
  ["", 0.32, Phone, "chamadas"],
  ["", 0.1, MonitorUp, "tela"],
  ["wide", 0.26, Users, "grupos"],
  ["", 0.05, Smile, "figurinhas"],
  ["", 0.38, BarChart3, "enquetes"],
  ["wide", 0.14, Timer, "temporárias"],
  ["", 0.22, Link2, "links"],
  ["", 0.3, null, ""],
  ["big", 0.08, null, ""],
  ["", 0.2, null, ""],
  ["", 0.34, null, ""],
  ["wide", 0.12, null, ""]
];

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
          <p>{admin ? "Acesso restrito. Gerencie contas, senhas e permissões." : "Entre com seu usuário e senha."}</p>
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
        {TILES.map(([size, dim, Icon, label], index) => (
          <span key={index} className={`tile ${size}`} style={{ "--d": dim, "--n": index }}>
            {Icon && <Icon className="tile-icon" size={size === "big" ? 44 : 28} strokeWidth={1.5} />}
            {label && <span className="tile-label">{label}</span>}
          </span>
        ))}
      </div>
      {form}
    </main>
  );
}

export function Logo({ size = 44 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="color-mix(in oklab, var(--accent) 70%, #fff)" />
          <stop offset="1" stopColor="var(--accent)" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill="var(--accent)" />
      <rect width="48" height="48" rx="14" fill="url(#logo-g)" />
      <path d="M12 14h6.4l5.6 14.2L29.6 14H36l-9.4 21.4h-5.2L12 14Z" fill="#fff" />
    </svg>
  );
}
