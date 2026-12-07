import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileBarChart, Paperclip, Pencil, Plus, Printer, Target, Trash2, Wallet, X } from "lucide-react";
import { api } from "../lib/api.js";
import { Avatar, Dialog, IconButton, Spinner } from "../ui/index.jsx";
import { todayKey } from "./TasksPanel.jsx";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (cents) => money.format((cents || 0) / 100);

/** "1.234,56" / "1234.5" / "R$ 80" → centavos */
function parseMoney(text) {
  const clean = String(text).replace(/[^\d,.-]/g, "");
  if (!clean) return NaN;
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  return Math.round(Number(normalized) * 100);
}

function monthLabel(key) {
  if (key === "all") return "todo o período";
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function shiftMonth(key, delta) {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export default function CommissionsPanel({ token, me, entry, version, onClose, toast }) {
  const { conversation } = entry;
  const [data, setData] = useState(null);
  const [month, setMonth] = useState(todayKey().slice(0, 7));
  const [person, setPerson] = useState(null);
  const [editing, setEditing] = useState(null);
  const [goalEdit, setGoalEdit] = useState(null);
  const [report, setReport] = useState(false);
  const goalFor = (userId) => (month === "all" ? 0 : (data?.goals || []).find((goal) => goal.userId === userId && goal.month === month)?.amountCents || 0);

  async function load() {
    try {
      setData(await api(`/api/conversations/${conversation.id}/commissions`, { token }));
    } catch (error) {
      toast(error.message, "error");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id, version]);

  const inPeriod = useMemo(() => (data?.commissions || []).filter((item) => month === "all" || item.date.startsWith(month)), [data, month]);
  const visible = person ? inPeriod.filter((item) => item.user?.id === person) : inPeriod;

  const perUser = useMemo(() => {
    const map = new Map();
    inPeriod.forEach((item) => {
      const key = item.user?.id || "?";
      const current = map.get(key) || { user: item.user, pending: 0, paid: 0 };
      current[item.status] += item.amountCents;
      map.set(key, current);
    });
    return [...map.values()].sort((a, b) => b.pending + b.paid - (a.pending + a.paid));
  }, [inPeriod]);

  const totals = inPeriod.reduce((sum, item) => ({ ...sum, [item.status]: sum[item.status] + item.amountCents }), { pending: 0, paid: 0 });

  async function toggleStatus(item) {
    if (!data.canEdit) return;
    const status = item.status === "paid" ? "pending" : "paid";
    setData((current) => ({ ...current, commissions: current.commissions.map((row) => (row.id === item.id ? { ...row, status } : row)) }));
    await api(`/api/commissions/${item.id}`, { token, method: "PATCH", json: { status } }).catch((error) => {
      toast(error.message, "error");
      load();
    });
  }

  function exportCsv() {
    const rows = [["Data", "Pessoa", "Usuário", "Descrição", "Valor", "Situação"]];
    visible.forEach((item) => rows.push([
      item.date.split("-").reverse().join("/"),
      item.user?.displayName || "",
      item.user?.username || "",
      item.description,
      (item.amountCents / 100).toFixed(2).replace(".", ","),
      item.status === "paid" ? "Paga" : "Pendente"
    ]));
    const csv = "﻿" + rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = `comissoes-${(conversation.title || "grupo").replace(/[^\w-]+/g, "-")}-${month}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <>
      <header className="aside-header">
        <IconButton label="Fechar" onClick={onClose}><X size={20} /></IconButton>
        <h2>comissões</h2>
        {data?.canEdit && inPeriod.length > 0 && <IconButton label="Relatório do período" onClick={() => setReport(true)}><FileBarChart size={19} /></IconButton>}
        {data?.canEdit && visible.length > 0 && <IconButton label="Exportar planilha (CSV)" onClick={exportCsv}><Download size={19} /></IconButton>}
      </header>

      <div className="period-bar">
        <IconButton label="Mês anterior" className="tiny" onClick={() => setMonth(month === "all" ? todayKey().slice(0, 7) : shiftMonth(month, -1))}><ChevronLeft size={18} /></IconButton>
        <button className="period-label" onClick={() => setMonth(month === "all" ? todayKey().slice(0, 7) : "all")} title="Alternar entre o mês e todo o período">
          {monthLabel(month)}
        </button>
        <IconButton label="Próximo mês" className="tiny" onClick={() => setMonth(month === "all" ? todayKey().slice(0, 7) : shiftMonth(month, 1))}><ChevronRight size={18} /></IconButton>
      </div>

      <div className="aside-body">
        {!data && <div className="center-pad"><Spinner /></div>}
        {data && (
          <>
            <div className="money-totals">
              <div><span>pendente</span><strong>{formatMoney(totals.pending)}</strong></div>
              <div><span>pago</span><strong className="paid">{formatMoney(totals.paid)}</strong></div>
            </div>
            {!data.canEdit && <p className="hint pad">Você vê só as suas comissões. Quem lança são os admins do grupo.</p>}

            {data.canEdit && (
              <div className="task-new">
                <button className="task-new-btn" onClick={() => setEditing({ userId: person || "", amount: "", description: "", date: todayKey(), status: "pending" })}>
                  <Plus size={18} /> Lançar comissão
                </button>
              </div>
            )}

            {perUser.length > 1 || (data.canEdit && perUser.length > 0) ? (
              <section className="per-user">
                <p className="task-group-label">por pessoa{person && <button className="link-btn" onClick={() => setPerson(null)}>ver todos</button>}</p>
                {perUser.map(({ user, pending, paid }, index) => (
                  <button
                    key={user?.id || index}
                    className={`person-total ${person === user?.id ? "on" : ""}`}
                    style={{ "--i": index }}
                    onClick={() => setPerson(person === user?.id ? null : user?.id)}
                  >
                    <Avatar src={user?.avatarUrl} name={user?.displayName} size={36} tint={user?.id} />
                    <span className="row-main">
                      <strong className="ellipsis">{user?.id === me.id ? "Você" : user?.displayName}</strong>
                      <small>{formatMoney(pending)} pendente · {formatMoney(paid)} pago</small>
                      {goalFor(user?.id) > 0 && (
                        <span className="goal">
                          <span className="goal-bar"><i style={{ width: `${Math.min(100, ((pending + paid) / goalFor(user.id)) * 100)}%` }} /></span>
                          <small>{Math.round(((pending + paid) / goalFor(user.id)) * 100)}% da meta de {formatMoney(goalFor(user.id))}</small>
                        </span>
                      )}
                    </span>
                    <span className="person-sum">{formatMoney(pending + paid)}</span>
                    {data.canEdit && month !== "all" && (
                      <span role="button" tabIndex={0} className="goal-edit" title="Definir meta do mês" onClick={(event) => {
                        event.stopPropagation();
                        setGoalEdit({ user, value: goalFor(user?.id) ? (goalFor(user.id) / 100).toFixed(2).replace(".", ",") : "" });
                      }}><Target size={15} /></span>
                    )}
                  </button>
                ))}
              </section>
            ) : null}

            <p className="task-group-label">lançamentos{person ? ` de ${perUser.find((item) => item.user?.id === person)?.user?.displayName.split(" ")[0] || ""}` : ""} · {visible.length}</p>
            {visible.length === 0 && (
              <div className="list-empty">
                <Wallet size={28} />
                <p>{data.canEdit ? "Nenhuma comissão neste período." : "Você não tem comissões neste período."}</p>
              </div>
            )}
            {visible.map((item, index) => (
              <div key={item.id} className="commission" style={{ "--i": Math.min(index, 10) }}>
                <Avatar src={item.user?.avatarUrl} name={item.user?.displayName} size={34} tint={item.user?.id} />
                <div className="row-main">
                  <strong className="ellipsis">{item.description || "Comissão"}</strong>
                  <small>{item.user?.id === me.id ? "Você" : item.user?.displayName} · {item.date.split("-").reverse().join("/")}</small>
                </div>
                <div className="commission-side">
                  <span className="amount">
                    {item.receipt && (
                      <a className="receipt-link" href={`${item.receipt.url}?token=${encodeURIComponent(token)}`} target="_blank" rel="noreferrer" title={`Comprovante: ${item.receipt.name}`} onClick={(event) => event.stopPropagation()}>
                        <Paperclip size={13} />
                      </a>
                    )}
                    {formatMoney(item.amountCents)}
                  </span>
                  <button
                    className={`pay-chip ${item.status}`}
                    disabled={!data.canEdit}
                    onClick={() => toggleStatus(item)}
                    title={data.canEdit ? "Alternar entre pendente e pago" : undefined}
                  >
                    {item.status === "paid" ? "pago" : "pendente"}
                  </button>
                </div>
                {data.canEdit && (
                  <IconButton label="Editar" className="tiny" onClick={() => setEditing({
                    id: item.id,
                    userId: item.user?.id || "",
                    amount: (item.amountCents / 100).toFixed(2).replace(".", ","),
                    description: item.description,
                    date: item.date,
                    status: item.status,
                    receiptName: item.receipt?.name
                  })}><Pencil size={15} /></IconButton>
                )}
              </div>
            ))}
          </>
        )}
      </div>

      {goalEdit && (
        <Dialog title={`meta de ${goalEdit.user?.displayName.split(" ")[0]} · ${monthLabel(month)}`} onClose={() => setGoalEdit(null)} actions={<>
          <button className="btn ghost" onClick={() => setGoalEdit(null)}>Cancelar</button>
          <button className="btn primary" onClick={async () => {
            const cents = parseMoney(goalEdit.value);
            try {
              await api(`/api/conversations/${conversation.id}/commission-goals`, { token, method: "PUT", json: { userId: goalEdit.user.id, month, amountCents: Number.isFinite(cents) ? cents : 0 } });
              setGoalEdit(null);
              load();
            } catch (error) {
              toast(error.message, "error");
            }
          }}>Salvar meta</button>
        </>}>
          <label className="field">
            <span>Valor da meta (R$) — deixe vazio para remover</span>
            <input autoFocus inputMode="decimal" value={goalEdit.value} onChange={(event) => setGoalEdit({ ...goalEdit, value: event.target.value })} placeholder="0,00" />
          </label>
        </Dialog>
      )}

      {report && (
        <ReportDialog
          title={conversation.title}
          period={monthLabel(month)}
          rows={perUser.map((row) => ({ ...row, goal: goalFor(row.user?.id) }))}
          totals={totals}
          entries={inPeriod}
          onClose={() => setReport(false)}
        />
      )}

      {editing && (
        <CommissionDialog
          token={token}
          value={editing}
          members={conversation.members.filter((member) => !member.deletedAt)}
          meId={me.id}
          conversationId={conversation.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          toast={toast}
        />
      )}
    </>
  );
}

function CommissionDialog({ token, value, members, meId, conversationId, onClose, onSaved, toast }) {
  const [form, setForm] = useState(value);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const cents = parseMoney(form.amount);

  async function save(event) {
    event.preventDefault();
    if (!form.userId) return toast("Escolha a pessoa.", "error");
    if (!(cents > 0)) return toast("Informe um valor válido, ex.: 150,00", "error");
    setBusy(true);
    const payload = { userId: form.userId, amountCents: cents, description: form.description, date: form.date, status: form.status };
    try {
      let id = form.id;
      if (id) await api(`/api/commissions/${id}`, { token, method: "PATCH", json: payload });
      else id = (await api(`/api/conversations/${conversationId}/commissions`, { token, method: "POST", json: payload })).commission.id;
      if (receipt) {
        const body = new FormData();
        body.append("receipt", receipt);
        await api(`/api/commissions/${id}/receipt`, { token, method: "POST", body });
      }
      onSaved();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  }

  async function remove() {
    try {
      await api(`/api/commissions/${form.id}`, { token, method: "DELETE" });
      toast("Lançamento apagado.");
      onSaved();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <Dialog title={form.id ? "editar comissão" : "lançar comissão"} onClose={onClose}>
      <form className="form-stack" onSubmit={save}>
        <label className="field">
          <span>Pessoa</span>
          <select value={form.userId} onChange={set("userId")} autoFocus={!form.userId}>
            <option value="">Escolha…</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.id === meId ? `${member.displayName} (você)` : member.displayName}</option>)}
          </select>
        </label>
        <div className="form-row">
          <label className="field">
            <span>Valor (R$)</span>
            <input inputMode="decimal" value={form.amount} onChange={set("amount")} placeholder="0,00" autoFocus={Boolean(form.userId)} />
          </label>
          <label className="field">
            <span>Data</span>
            <input type="date" value={form.date} onChange={set("date")} />
          </label>
        </div>
        {cents > 0 && <p className="hint">{formatMoney(cents)}</p>}
        <label className="field">
          <span>Descrição</span>
          <input maxLength={300} value={form.description} onChange={set("description")} placeholder="Ex.: venda do plano anual — cliente X" />
        </label>
        <label className="field">
          <span>Comprovante (imagem ou PDF){form.receiptName ? ` · atual: ${form.receiptName}` : ""}</span>
          <input type="file" accept="image/*,application/pdf" onChange={(event) => setReceipt(event.target.files?.[0] || null)} />
        </label>
        <div className="segmented">
          {[["pending", "pendente"], ["paid", "pago"]].map(([id, label]) => (
            <button key={id} type="button" className={form.status === id ? "on" : ""} onClick={() => setForm({ ...form, status: id })}>{label}</button>
          ))}
        </div>
        <footer className="dialog-actions">
          {form.id && <button type="button" className="btn danger-text" onClick={remove}><Trash2 size={16} /> Apagar</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={busy}>{busy ? <Spinner /> : "Salvar"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function ReportDialog({ title, period, rows, totals, entries, onClose }) {
  return (
    <div className="report-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="report" id="commission-report">
        <header className="report-head">
          <div>
            <h2>Relatório de comissões</h2>
            <p>{title} · {period}</p>
          </div>
          <div className="report-actions no-print">
            <button className="btn primary" onClick={() => window.print()}><Printer size={16} /> Imprimir / PDF</button>
            <IconButton label="Fechar" onClick={onClose}><X size={20} /></IconButton>
          </div>
        </header>
        <div className="report-totals">
          <div><span>Total</span><strong>{formatMoney(totals.pending + totals.paid)}</strong></div>
          <div><span>Pago</span><strong>{formatMoney(totals.paid)}</strong></div>
          <div><span>Pendente</span><strong>{formatMoney(totals.pending)}</strong></div>
          <div><span>Lançamentos</span><strong>{entries.length}</strong></div>
        </div>
        <table>
          <thead><tr><th>Pessoa</th><th>Pago</th><th>Pendente</th><th>Total</th><th>Meta</th><th>%</th></tr></thead>
          <tbody>
            {rows.map(({ user, pending, paid, goal }) => (
              <tr key={user?.id}>
                <td>{user?.displayName}</td>
                <td>{formatMoney(paid)}</td>
                <td>{formatMoney(pending)}</td>
                <td><strong>{formatMoney(pending + paid)}</strong></td>
                <td>{goal ? formatMoney(goal) : "—"}</td>
                <td>{goal ? `${Math.round(((pending + paid) / goal) * 100)}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Lançamentos</h3>
        <table>
          <thead><tr><th>Data</th><th>Pessoa</th><th>Descrição</th><th>Situação</th><th>Valor</th></tr></thead>
          <tbody>
            {entries.slice().sort((a, b) => a.date.localeCompare(b.date)).map((item) => (
              <tr key={item.id}>
                <td>{item.date.split("-").reverse().join("/")}</td>
                <td>{item.user?.displayName}</td>
                <td>{item.description || "—"}</td>
                <td>{item.status === "paid" ? "Pago" : "Pendente"}</td>
                <td>{formatMoney(item.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="report-foot">Gerado pelo VyChat em {new Date().toLocaleString("pt-BR")}</p>
      </section>
    </div>
  );
}
