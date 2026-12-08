import React, { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { Spinner } from "../ui/index.jsx";
import { Logo } from "./Login.jsx";

export default function InviteSignup({ token }) {
  const [state, setState] = useState("checking");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ displayName: "", username: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  useEffect(() => {
    api(`/api/invites/${encodeURIComponent(token)}`).then(() => setState("ok")).catch((err) => {
      setError(err.message);
      setState("invalid");
    });
  }, [token]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (form.password !== form.confirm) return setError("A confirmação não bate com a senha.");
    setBusy(true);
    try {
      const data = await api(`/api/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        json: { displayName: form.displayName, username: form.username, password: form.password }
      });
      localStorage.setItem("chat_session", JSON.stringify(data));
      window.location.replace("/");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-art" aria-hidden="true">
        {Array.from({ length: 9 }).map((_, index) => <span key={index} className={`tile ${index === 0 ? "big" : index % 3 === 0 ? "wide" : ""}`} style={{ "--d": (index % 4) * 0.09 + 0.05, "--n": index }} />)}
      </div>
      <form className={`login-card ${error ? "shake" : ""}`} onSubmit={submit} key={error || "form"}>
        <div className="login-brand">
          <Logo size={48} />
          <div>
            <h1>criar conta</h1>
            <p>Você foi convidado para o VyChat.</p>
          </div>
        </div>
        {state === "checking" && <Spinner />}
        {state === "invalid" && <p className="form-error">{error}</p>}
        {state === "ok" && (
          <>
            <label className="field"><span>Seu nome</span><input autoFocus value={form.displayName} onChange={set("displayName")} placeholder="Como os outros vão te ver" /></label>
            <label className="field"><span>Usuário (para entrar)</span><input value={form.username} onChange={set("username")} autoCapitalize="none" placeholder="ex.: joao.silva" /></label>
            <label className="field"><span>Senha</span><input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" /></label>
            <label className="field"><span>Confirmar senha</span><input type="password" value={form.confirm} onChange={set("confirm")} autoComplete="new-password" /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn primary block" disabled={busy || !form.username || !form.password}>{busy ? <Spinner /> : "Criar conta e entrar"}</button>
          </>
        )}
        <a className="back-link" href="/">Já tenho conta</a>
      </form>
    </main>
  );
}
