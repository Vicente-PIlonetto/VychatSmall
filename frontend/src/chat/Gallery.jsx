import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Images, Link2, Play, X } from "lucide-react";
import { api, fileUrl } from "../lib/api.js";
import { fileSize, listDate } from "../lib/format.js";
import { Avatar, IconButton, Spinner } from "../ui/index.jsx";
import { MediaViewer } from "./ChatView.jsx";

const TABS = [
  ["media", "Fotos e vídeos", Images],
  ["docs", "Arquivos", FileText],
  ["links", "Links", Link2]
];
const EMPTY = { media: "Nenhuma foto ou vídeo por aqui.", docs: "Nenhum arquivo por aqui.", links: "Nenhum link por aqui." };
const MONTH = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });

/** Agrupa por mês, mantendo a ordem (mais recente primeiro). */
export function groupByMonth(items) {
  const groups = [];
  for (const item of items) {
    const month = MONTH.format(new Date(item.createdAt));
    const label = month.charAt(0).toUpperCase() + month.slice(1);
    if (groups[groups.length - 1]?.label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(item);
  }
  return groups;
}

export default function Gallery({ token, conversation, meId, onClose, onJump }) {
  const [tab, setTab] = useState("media");
  const [sender, setSender] = useState(null);
  const [state, setState] = useState({ items: null, next: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewer, setViewer] = useState(null);
  const sentinelRef = useRef(null);
  const members = conversation.type === "group" ? conversation.members.filter((member) => !member.deletedAt) : conversation.members;

  const query = (before) => `/api/conversations/${conversation.id}/library?type=${tab}${sender ? `&sender=${sender}` : ""}${before ? `&before=${encodeURIComponent(before)}` : ""}`;

  useEffect(() => {
    let alive = true;
    setState({ items: null, next: null });
    api(query(), { token })
      .then((data) => alive && setState(data))
      .catch(() => alive && setState({ items: [], next: null }));
    return () => { alive = false; };
  }, [conversation.id, tab, sender, token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rolagem infinita: carrega mais quando o fim da lista aparece.
  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || !state.next) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) more();
    }, { rootMargin: "400px" });
    observer.observe(target);
    return () => observer.disconnect();
  });

  async function more() {
    if (loadingMore || !state.next) return;
    setLoadingMore(true);
    const data = await api(query(state.next), { token }).catch(() => null);
    if (data) setState((current) => ({ items: [...current.items, ...data.items], next: data.next }));
    setLoadingMore(false);
  }

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && viewer == null) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [viewer, onClose]);

  const groups = useMemo(() => groupByMonth(state.items || []), [state.items]);
  const viewerItems = useMemo(() => (tab === "media" ? (state.items || []).map((item) => ({
    file: item,
    message: { id: item.messageId, senderId: item.senderId, senderName: item.senderName, createdAt: item.createdAt, content: "" }
  })) : []), [state.items, tab]);
  const first = (name = "") => name.split(" ")[0];
  let mediaIndex = -1;

  return (
    <div className="gallery" role="dialog" aria-modal="true" aria-label="Galeria da conversa">
      <header className="gallery-top">
        <div className="gallery-title">
          <Avatar src={conversation.avatarUrl} name={conversation.title} size={36} tint={conversation.peer?.id || conversation.id} />
          <span>
            <strong className="ellipsis">Galeria</strong>
            <small className="ellipsis">{conversation.title}</small>
          </span>
        </div>
        <nav className="gallery-tabs" aria-label="Tipo">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} className={tab === id ? "on" : ""} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} /><span>{label}</span></button>
          ))}
        </nav>
        <IconButton label="Fechar galeria" onClick={onClose}><X size={22} /></IconButton>
      </header>

      {members.length > 1 && (
        <div className="gallery-people" role="radiogroup" aria-label="Quem enviou">
          <button role="radio" aria-checked={!sender} className={!sender ? "on" : ""} onClick={() => setSender(null)}>Todos</button>
          {members.map((member) => (
            <button key={member.id} role="radio" aria-checked={sender === member.id} className={sender === member.id ? "on" : ""} onClick={() => setSender(sender === member.id ? null : member.id)}>
              <Avatar src={member.avatarUrl} name={member.displayName} size={20} tint={member.id} />
              {member.id === meId ? "Você" : first(member.displayName)}
            </button>
          ))}
        </div>
      )}

      <div className="gallery-body">
        {!state.items && <div className="center-pad"><Spinner size={26} /></div>}
        {state.items?.length === 0 && <p className="gallery-empty">{EMPTY[tab]}</p>}
        {groups.map((group) => (
          <section key={group.label} className="gallery-month">
            <h3>{group.label}</h3>
            {tab === "media" && (
              <div className="gallery-grid">
                {group.items.map((item) => {
                  mediaIndex += 1;
                  const index = mediaIndex;
                  return (
                    <button key={item.id} className="gallery-tile" onClick={() => setViewer(index)} title={`${item.senderId === meId ? "Você" : item.senderName} · ${listDate(item.createdAt)}`}>
                      {item.kind === "image"
                        ? <img src={fileUrl(item, token)} alt="" loading="lazy" decoding="async" />
                        : <><video src={`${fileUrl(item, token)}#t=0.1`} preload="metadata" muted playsInline /><span className="gallery-play"><Play size={16} fill="currentColor" /></span></>}
                    </button>
                  );
                })}
              </div>
            )}
            {tab === "docs" && group.items.map((item) => (
              <div key={item.id} className="gallery-row">
                <span className="gallery-row-icon"><FileText size={20} /></span>
                <button className="row-main" onClick={() => onJump(item.messageId)} title="Ir para a mensagem">
                  <strong className="ellipsis">{item.originalName}</strong>
                  <small>{fileSize(item.size)} · {item.senderId === meId ? "você" : first(item.senderName)} · {listDate(item.createdAt)}</small>
                </button>
                <a className="icon-btn" href={fileUrl(item, token, true)} download={item.originalName} title="Baixar" aria-label="Baixar"><Download size={18} /></a>
              </div>
            ))}
            {tab === "links" && group.items.map((item, index) => {
              let host = item.url;
              try { host = new URL(item.url).hostname.replace(/^www\./, ""); } catch { /* fica a url */ }
              return (
                <div key={`${item.messageId}-${index}`} className="gallery-row">
                  <span className="gallery-row-icon link">{host.slice(0, 1).toUpperCase()}</span>
                  <a className="row-main" href={item.url} target="_blank" rel="noreferrer noopener">
                    <strong className="ellipsis">{host}</strong>
                    <small className="ellipsis">{item.url.replace(/^https?:\/\//, "")}</small>
                  </a>
                  <button className="gallery-row-jump" onClick={() => onJump(item.messageId)}>{item.senderId === meId ? "você" : first(item.senderName)} · {listDate(item.createdAt)}</button>
                </div>
              );
            })}
          </section>
        ))}
        {state.next && <div ref={sentinelRef} className="center-pad">{loadingMore && <Spinner />}</div>}
      </div>

      {viewer != null && viewerItems[viewer] && (
        <MediaViewer
          items={viewerItems}
          index={viewer}
          token={token}
          meId={meId}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          onJump={(message) => { setViewer(null); onJump(message.id); }}
        />
      )}
    </div>
  );
}
