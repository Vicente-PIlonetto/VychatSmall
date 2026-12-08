import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";
import { fileSize, lastSeenLabel } from "../lib/format.js";
import { Avatar, Spinner } from "../ui/index.jsx";

const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const number = new Intl.NumberFormat("pt-BR");
const plural = (n, one, many) => `${number.format(n)} ${n === 1 ? one : many}`;

/** Escala "redonda" para o eixo: 0, passo, 2·passo… cobrindo o máximo. */
export function niceTicks(max, count = 3) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(Math.round(value));
  return ticks;
}

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    setWidth(Math.floor(element.getBoundingClientRect().width));
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Barra com topo arredondado (4px) e base reta no eixo. */
function barPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  if (h <= 0) return "";
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Barras verticais de uma série só: título nomeia, tooltip ao passar, tabela opcional. */
function Bars({ title, data, height = 180, labelEvery = 1, unit, tableHead }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const left = 34;
  const bottom = 22;
  const top = 8;
  const plotW = Math.max(0, width - left - 4);
  const plotH = height - top - bottom;
  const max = Math.max(...data.map((item) => item.value), 0);
  const ticks = niceTicks(max);
  const scaleTop = ticks[ticks.length - 1] || 1;
  const slot = data.length ? plotW / data.length : 0;
  const gap = 2;
  const barW = Math.max(1, slot - gap);
  const y = (value) => top + plotH - (value / scaleTop) * plotH;
  const peak = data.reduce((best, item, index) => (item.value > (data[best]?.value ?? -1) ? index : best), 0);

  return (
    <figure className="chart">
      <figcaption>
        <h3>{title}</h3>
        <button className="chart-toggle" onClick={() => setTable((value) => !value)}>{table ? "Ver gráfico" : "Ver tabela"}</button>
      </figcaption>
      {table ? (
        <div className="chart-table-wrap">
          <table className="chart-table">
            <thead><tr><th>{tableHead}</th><th>{unit}</th></tr></thead>
            <tbody>{data.map((item) => <tr key={item.key}><td>{item.tip}</td><td>{number.format(item.value)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="chart-plot" ref={ref} style={{ height }} onMouseLeave={() => setHover(null)}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={`${title}. Maior valor: ${data[peak]?.tip}, ${plural(data[peak]?.value || 0, unit.replace(/s$/, ""), unit)}.`}>
              {ticks.map((tick) => (
                <g key={tick} className="chart-grid">
                  <line x1={left} x2={width - 4} y1={y(tick)} y2={y(tick)} />
                  <text x={left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{number.format(tick)}</text>
                </g>
              ))}
              {data.map((item, index) => {
                const x = left + index * slot + gap / 2;
                const barY = y(item.value);
                return (
                  <g key={item.key}>
                    <path className={`chart-bar ${hover === index ? "on" : ""} ${hover != null && hover !== index ? "dim" : ""}`} d={barPath(x, barY, barW, top + plotH - barY)} />
                    {index % labelEvery === 0 && (
                      <text className="chart-x" x={x + barW / 2} y={height - 6} textAnchor="middle">{item.label}</text>
                    )}
                    {/* Área de toque: a coluna inteira, maior que a barra. */}
                    <rect className="chart-hit" x={left + index * slot} y={top} width={slot} height={plotH} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${item.tip}: ${plural(item.value, unit.replace(/s$/, ""), unit)}`} />
                  </g>
                );
              })}
              <line className="chart-base" x1={left} x2={width - 4} y1={top + plotH} y2={top + plotH} />
              {max > 0 && hover == null && (
                <text className="chart-peak" x={Math.min(width - 30, Math.max(left + 20, left + peak * slot + slot / 2))} y={y(data[peak].value) - 6} textAnchor="middle">{number.format(data[peak].value)}</text>
              )}
            </svg>
          )}
          {hover != null && data[hover] && (
            <div className="chart-tip" style={{ left: Math.min(Math.max(left + hover * slot + slot / 2, 70), width - 70), top: Math.max(0, y(data[hover].value) - 52) }}>
              <small>{data[hover].tip}</small>
              <strong>{plural(data[hover].value, unit.replace(/s$/, ""), unit)}</strong>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

export default function Usage({ token, onStorage }) {
  const [data, setData] = useState(null);
  const [storage, setStorage] = useState(null);
  useEffect(() => {
    api("/api/admin/usage", { token }).then(setData).catch(() => setData({ error: true }));
    api("/api/admin/storage", { token }).then(setStorage).catch(() => {});
  }, [token]);

  if (!data) return <section className="admin-body"><div className="center-pad"><Spinner /></div></section>;
  if (data.error) return <section className="admin-body"><p className="list-empty">Não foi possível carregar os números.</p></section>;

  const { totals } = data;
  const days = data.perDay.map((item) => {
    const date = new Date(`${item.day}T12:00:00Z`);
    return { key: item.day, value: item.messages, label: SHORT.format(date), tip: item.day === data.today ? `Hoje, ${SHORT.format(date)}` : WEEKDAY.format(date).replace(".", "") };
  });
  const hours = data.perHour.map((item) => ({ key: item.hour, value: item.messages, label: `${item.hour}h`, tip: `${String(item.hour).padStart(2, "0")}h–${String((item.hour + 1) % 24).padStart(2, "0")}h` }));
  const topPerson = Math.max(1, ...data.people.map((person) => person.messages));
  const space = (storage?.byUser || []).slice(0, 5);
  const topSpace = Math.max(1, ...space.map((row) => row.bytes));
  const avg = Math.round(totals.period / data.days);

  return (
    <section className="admin-body usage">
      <div className="admin-head"><div><h1>uso</h1><p>Últimos {data.days} dias, no horário de Brasília. Só contagens: o conteúdo das conversas não aparece aqui.</p></div></div>

      <div className="stat-tiles">
        <div><span>Mensagens hoje</span><strong>{number.format(totals.today)}</strong><small>média de {number.format(avg)} por dia</small></div>
        <div><span>Últimos 7 dias</span><strong>{number.format(totals.week)}</strong><small>{plural(totals.period, "mensagem", "mensagens")} em {data.days} dias</small></div>
        <div><span>Pessoas ativas</span><strong>{number.format(totals.activeWeek)}</strong><small>escreveram nos últimos 7 dias</small></div>
        <div><span>Abriram o app</span><strong>{number.format(totals.openedWeek)}</strong><small>de {plural(totals.accounts, "conta", "contas")}, em 7 dias</small></div>
      </div>

      <Bars title="Mensagens por dia" data={days} labelEvery={days.length > 20 ? 5 : 1} unit="mensagens" tableHead="Dia" />
      <Bars title="Horários de pico" data={hours} height={150} labelEvery={3} unit="mensagens" tableHead="Horário" />

      <div className="usage-columns">
        <section>
          <h2 className="storage-title">quem mais conversa</h2>
          <div className="admin-table">
            {data.people.length === 0 && <p className="list-empty">Ninguém escreveu nos últimos {data.days} dias.</p>}
            {data.people.map((person) => (
              <div key={person.id} className="usage-row">
                <span className="admin-person">
                  <Avatar src={person.avatarUrl} name={person.displayName} size={32} tint={person.id} />
                  <span><strong className="ellipsis">{person.displayName}</strong><small className="ellipsis" title={person.lastSeenAt ? lastSeenLabel(person.lastSeenAt) : undefined}>@{person.username}</small></span>
                </span>
                <span className="usage-meter"><i style={{ width: `${(person.messages / topPerson) * 100}%` }} /></span>
                <span className="usage-num"><strong>{number.format(person.messages)}</strong><small>{number.format(person.week)} na semana</small></span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <div className="usage-head"><h2 className="storage-title">espaço por pessoa</h2><button className="chart-toggle" onClick={onStorage}>Ver tudo</button></div>
          <div className="admin-table">
            {!storage && <div className="center-pad"><Spinner /></div>}
            {storage && space.length === 0 && <p className="list-empty">Nenhum arquivo enviado ainda.</p>}
            {space.map((row) => (
              <div key={row.id} className="usage-row">
                <span className="admin-person">
                  <Avatar name={row.displayName} size={32} tint={row.id} />
                  <span><strong className="ellipsis">{row.displayName}</strong><small>{plural(row.files, "arquivo", "arquivos")}</small></span>
                </span>
                <span className="usage-meter"><i style={{ width: `${(row.bytes / topSpace) * 100}%` }} /></span>
                <span className="usage-num"><strong>{fileSize(row.bytes)}</strong></span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
