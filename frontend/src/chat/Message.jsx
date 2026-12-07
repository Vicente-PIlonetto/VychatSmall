import React, { memo, useEffect, useRef, useState } from "react";
import { Timer,
  AlertCircle,
  Ban,
  ListChecks,
  Forward,
  MoreHorizontal,
  PhoneCall,
  Reply,
  Clock3,
  Download,
  FileText,
  Headphones,
  Image as ImageIcon,
  Pause,
  Play,
  Smile,
  Video
} from "lucide-react";
import { fileUrl } from "../lib/api.js";
import { getPrefs } from "../lib/prefs.js";
import { buzz } from "../lib/sound.js";
import { GameCard, PollCard } from "./Extras.jsx";
import { fileSize, formatDuration, formatTime, nameColor } from "../lib/format.js";


/* ── Formatação estilo WhatsApp: *negrito* _itálico_ ~riscado~ `código` + links ── */

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;
const MARK_RE = /(```[\s\S]+?```|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;

function formatMarks(text, keyBase) {
  return text.split(MARK_RE).map((part, index) => {
    const key = `${keyBase}-${index}`;
    if (/^```[\s\S]+```$/.test(part)) return <code key={key} className="code-block">{part.slice(3, -3)}</code>;
    if (/^`[^`]+`$/.test(part)) return <code key={key}>{part.slice(1, -1)}</code>;
    if (/^\*[^*]+\*$/.test(part)) return <strong key={key}>{part.slice(1, -1)}</strong>;
    if (/^_[^_]+_$/.test(part)) return <em key={key}>{part.slice(1, -1)}</em>;
    if (/^~[^~]+~$/.test(part)) return <s key={key}>{part.slice(1, -1)}</s>;
    return part;
  });
}

function withMentions(text, mentions, meId, keyBase) {
  if (!mentions?.length) return formatMarks(text, keyBase);
  const byName = new Map(mentions.map((user) => [user.username.toLowerCase(), user]));
  return text.split(/(@[\w.-]{2,40})/g).map((part, index) => {
    if (/^@(todos|all)$/i.test(part)) {
      return <span key={`${keyBase}-${index}`} className={`mention ${mentions.some((user) => user.id === meId) ? "me" : ""}`}>{part}</span>;
    }
    const user = part.startsWith("@") && byName.get(part.slice(1).toLowerCase());
    if (!user) return <React.Fragment key={`${keyBase}-${index}`}>{formatMarks(part, `${keyBase}-${index}`)}</React.Fragment>;
    return <span key={`${keyBase}-${index}`} className={`mention ${user.id === meId ? "me" : ""}`}>@{user.displayName}</span>;
  });
}

export function RichText({ text, mentions, meId }) {
  return text.split(URL_RE).map((part, index) => (
    index % 2 === 1
      ? <a key={index} href={part} target="_blank" rel="noreferrer noopener">{part}</a>
      : <React.Fragment key={index}>{withMentions(part, mentions, meId, index)}</React.Fragment>
  ));
}

function LinkCard({ preview, token }) {
  const [imageOk, setImageOk] = useState(true);
  return (
    <a className="link-card" href={preview.url} target="_blank" rel="noopener noreferrer">
      {preview.imageUrl && imageOk && (
        <img src={`${preview.imageUrl}?token=${encodeURIComponent(token)}`} alt="" loading="lazy" onError={() => setImageOk(false)} />
      )}
      <span className="lc-text">
        {preview.title && <strong className="ellipsis-2">{preview.title}</strong>}
        {preview.description && <span className="lc-desc ellipsis-2">{preview.description}</span>}
        <small>{preview.siteName || preview.domain}</small>
      </span>
    </a>
  );
}

export function plainText(text = "") {
  return text.replace(/```([\s\S]+?)```/g, "$1").replace(/[*_~`]([^*_~`\n]+)[*_~`]/g, "$1");
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u;
function emojiOnlyCount(text = "") {
  if (!text || !EMOJI_ONLY.test(text) || /\d/.test(text)) return 0;
  return [...new Intl.Segmenter("pt", { granularity: "grapheme" }).segment(text.trim())].filter((s) => s.segment.trim()).length;
}

export function receiptFor(message, conversation, meId) {
  if (message.pending) return "pending";
  if (message.failed) return "failed";
  const others = conversation.members.filter((member) => member.id !== meId && (!member.joinedAt || member.joinedAt <= message.createdAt));
  if (others.length === 0) return "sent";
  if (others.every((member) => (member.lastReadAt || "") >= message.createdAt)) return "read";
  if (others.every((member) => (member.lastDeliveredAt || "") >= message.createdAt)) return "delivered";
  return "sent";
}

function ReceiptIcon({ status }) {
  if (status === "pending") return <Clock3 size={13} className="tick" aria-label="Enviando" />;
  if (status === "failed") return <AlertCircle size={14} className="tick failed" aria-label="Não enviada" />;
  // Enviada/entregue/vista aparecem na linha "Visto" embaixo da última mensagem.
  return null;
}

function Message({ toast, onOpenTask, onJoinCall, callActive, message, animate, mine, meId, group, continued, runNext, status, token, highlighted, onMenu, onReact, onReply, onJump, onOpenMedia, onRetry, onDiscard, usersById }) {
  const [pressTimer, setPressTimer] = useState(null);
  const swipe = useRef({ x: 0, y: 0, dx: 0, active: false });
  const [dx, setDx] = useState(0);

  if (message.kind === "task") {
    return (
      <div className={`system-line task-event ${animate ? "enter-fade" : ""}`} data-message-id={message.id}>
        <span role="button" tabIndex={0} onClick={() => onOpenTask?.(message.refId)} onKeyDown={(event) => event.key === "Enter" && onOpenTask?.(message.refId)}>
          <ListChecks size={14} /> {message.senderId === meId ? "Você" : message.senderName} {message.content}
        </span>
      </div>
    );
  }

  if (message.kind === "call") {
    const started = !/encerrou/.test(message.content);
    return (
      <div className={`system-line call-event ${animate ? "enter-fade" : ""}`} data-message-id={message.id}>
        <span>
          <PhoneCall size={14} /> {message.senderId === meId ? "Você" : message.senderName} {message.content}
          {started && callActive && <button className="join-link" onClick={onJoinCall}>entrar</button>}
        </span>
      </div>
    );
  }

  if (message.kind === "system") {
    return (
      <div className={`system-line ${animate ? "enter-fade" : ""}`} data-message-id={message.id}>
        <span>{message.senderId === meId ? "Você" : message.senderName} {message.content}</span>
      </div>
    );
  }

  const deleted = Boolean(message.deletedAt);
  const isSticker = message.kind === "sticker" && !deleted;
  const emojiCount = deleted || isSticker || message.attachments?.length ? 0 : emojiOnlyCount(message.content);
  const big = emojiCount > 0 && emojiCount <= 3;
  const reactions = groupReactions(message.reactions || []);
  const mediaOnly = !message.content && message.attachments?.length > 0 && message.attachments.every((file) => file.kind === "image" || file.kind === "video");
  const hasMedia = !deleted && message.attachments?.some((file) => file.kind === "image" || file.kind === "video");

  function openMenu(event) {
    event.preventDefault();
    event.stopPropagation();
    if (deleted && !mine) return onMenu({ x: event.clientX, y: event.clientY, message, limited: true });
    const point = event.clientX ? { x: event.clientX, y: event.clientY } : (() => {
      const rect = event.currentTarget.getBoundingClientRect();
      return { x: rect.left, y: rect.bottom };
    })();
    onMenu({ ...point, message });
  }

  // Toque longo abre o menu; arrastar para a direita responde.
  const touchHandlers = {
    onTouchStart(event) {
      const touch = event.touches[0];
      swipe.current = { x: touch.clientX, y: touch.clientY, dx: 0, active: true };
      setPressTimer(setTimeout(() => {
        swipe.current.active = false;
        navigator.vibrate?.(15);
        onMenu({ x: touch.clientX, y: touch.clientY, message });
      }, 480));
    },
    onTouchMove(event) {
      const touch = event.touches[0];
      const moveX = touch.clientX - swipe.current.x;
      const moveY = Math.abs(touch.clientY - swipe.current.y);
      if (Math.abs(moveX) > 8 || moveY > 8) clearTimeout(pressTimer);
      if (!swipe.current.active || deleted || moveY > 30) return;
      const next = Math.max(0, Math.min(80, moveX));
      swipe.current.dx = next;
      setDx(next);
    },
    onTouchEnd() {
      clearTimeout(pressTimer);
      if (swipe.current.dx > 56) onReply(message);
      swipe.current.active = false;
      setDx(0);
    }
  };

  // Dois cliques: reage com o emoji rápido e ele "estoura" em cima da bolha (nunca tira a reação).
  const [burst, setBurst] = useState(null);
  function quickReact(event) {
    if (deleted || message.pending || event.target.closest("button, a, input, textarea, video, audio, .poll, .game-card, .media-grid, .file-card")) return;
    window.getSelection?.()?.removeAllRanges();
    const emoji = getPrefs().quickReaction || "❤️";
    const already = (message.reactions || []).some((item) => item.emoji === emoji && item.userId === meId);
    if (!already) onReact(message, emoji);
    setBurst({ emoji, key: Date.now() });
    buzz(12);
  }

  return (
    <div
      className={`msg-row ${animate ? "enter" : ""} ${mine ? "mine" : "theirs"} ${continued ? "cont" : ""} ${runNext ? "run-next" : ""} ${group && !mine ? "in-group" : ""} ${highlighted ? "flash" : ""} ${message.pending ? "is-pending" : ""}`}
      data-message-id={message.id}
      style={group && !mine ? { "--name": nameColor(message.senderId) } : undefined}
      onContextMenu={openMenu}
      {...touchHandlers}
    >
      <div className="swipe-hint" style={{ opacity: dx / 60 }} aria-hidden="true">↩</div>
      <div className="reaction-line">
        <div className="bubble-wrap">
          {burst && (
            <span key={burst.key} className="react-burst" aria-hidden="true" onAnimationEnd={() => setBurst(null)}>
              <b>{burst.emoji}</b>
              {[0, 1, 2, 3, 4, 5].map((index) => <i key={index} style={{ "--a": `${index * 60}deg` }}>{burst.emoji}</i>)}
            </span>
          )}
          <div onDoubleClick={quickReact} className={`bubble ${message.poll || message.game ? "poll-bubble" : ""} ${message.mentions?.some((user) => user.id === meId) ? "mentions-me" : ""} ${isSticker ? "sticker-bubble" : ""} ${big ? "emoji-big" : ""} ${mediaOnly ? "media-only" : ""} ${hasMedia ? "has-media" : ""} ${deleted ? "deleted" : ""}`} style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
            {group && !mine && !continued && (
              <span className="sender" style={{ "--name": nameColor(message.senderId) }}>{message.senderName}</span>
            )}
            {message.forwarded && !deleted && <span className="forwarded"><Forward size={13} /> Encaminhada</span>}
            {!deleted && message.replyTo && <Quote reply={message.replyTo} meId={meId} token={token} onJump={onJump} />}
            {message.game && !deleted ? (
              <GameCard message={message} meId={meId} token={token} usersById={usersById} toast={toast} onJoinCall={onJoinCall} callActive={callActive} />
            ) : message.poll && !deleted ? (
              <PollCard message={message} meId={meId} token={token} usersById={usersById} toast={toast} />
            ) : isSticker ? (
              <img className="sticker-img" src={message.content} alt="Figurinha" draggable={false} />
            ) : deleted ? (
              <p className="text deleted-text"><Ban size={15} /> {mine ? "Você apagou esta mensagem" : "Esta mensagem foi apagada"}</p>
            ) : (
              <>
                {message.attachments?.length > 0 && (
                  <Attachments files={message.attachments} token={token} progress={message.progress} pending={message.pending} onOpenMedia={onOpenMedia} message={message} />
                )}
                {message.content && <p className="text"><RichText text={message.content} mentions={message.mentions} meId={meId} /></p>}
                {message.linkPreview && <LinkCard preview={message.linkPreview} token={token} />}
              </>
            )}
            <span className={`meta ${mediaOnly ? "on-media" : ""}`}>
              {message.editedAt && !deleted && <span className="edited">editada</span>}
              {message.expiresAt && !deleted && <Timer className="msg-timer" size={11} aria-label="Mensagem temporária" />}
              <time>{formatTime(message.createdAt)}</time>
              {mine && !deleted && <ReceiptIcon status={status} />}
            </span>
          </div>
          {!deleted && !message.pending && !message.failed && (
            <div className="msg-toolbar" role="toolbar" aria-label="Ações da mensagem">
              <button className="react-btn" onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu({ x: rect.left, y: rect.bottom + 4, message, picker: true });
              }}><Smile size={16} /> Reagir</button>
              <button onClick={() => onReply(message)}><Reply size={16} /> Responder</button>
              <button aria-label="Mais opções" onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu({ x: rect.left, y: rect.bottom + 4, message });
              }}><MoreHorizontal size={16} /></button>
            </div>
          )}
        </div>
        {reactions.length > 0 && (
          <div className="reactions">
            {reactions.map(({ emoji, users }) => (
              <button
                key={emoji}
                className={`reaction ${users.includes(meId) ? "mine" : ""}`}
                title={users.map((id) => (id === meId ? "Você" : usersById.get(id)?.displayName || "Alguém")).join(", ")}
                onClick={() => onReact(message, emoji)}
              >
                {emoji}<small>{users.length}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      {message.failed && (
        <div className="failed-actions">
          <span>Não enviada.</span>
          <button onClick={() => onRetry(message)}>Tentar de novo</button>
          <button onClick={() => onDiscard(message)}>Descartar</button>
        </div>
      )}
    </div>
  );
}

export default memo(Message);

const REPLY_KIND_LABEL = { image: "Foto", video: "Vídeo", audio: "Mensagem de voz", file: "Documento" };

function Quote({ reply, meId, token, onJump }) {
  const unavailable = reply.missing || reply.deleted;
  const thumb = reply.sticker || (reply.thumbUrl ? `${reply.thumbUrl}?token=${encodeURIComponent(token)}` : null);
  const text = unavailable
    ? "Mensagem apagada"
    : reply.sticker ? "Figurinha"
      : plainText(reply.content) || REPLY_KIND_LABEL[reply.attachmentKind] || "Anexo";
  return (
    <button className={`quote ${thumb ? "has-thumb" : ""}`} onClick={() => onJump(reply.id)} style={{ "--quote-color": nameColor(reply.senderId || "") }}>
      <span className="quote-body">
        <strong className="ellipsis">{reply.senderId === meId ? "Você" : reply.senderName || "Mensagem"}</strong>
        <span className={`ellipsis-2 ${unavailable ? "quote-muted" : ""}`}>
          {!unavailable && !reply.sticker && reply.attachmentKind && <MediaIcon kind={reply.attachmentKind} size={13} />} {text}
        </span>
      </span>
      {thumb && !unavailable && <img className={`quote-thumb ${reply.sticker ? "is-sticker" : ""}`} src={thumb} alt="" />}
    </button>
  );
}

function groupReactions(reactions) {
  const map = new Map();
  reactions.forEach(({ emoji, userId }) => {
    if (!map.has(emoji)) map.set(emoji, []);
    map.get(emoji).push(userId);
  });
  return [...map.entries()].map(([emoji, users]) => ({ emoji, users }));
}

function Attachments({ files, token, progress, pending, onOpenMedia, message }) {
  const visual = files.filter((file) => file.kind === "image" || file.kind === "video");
  const others = files.filter((file) => file.kind !== "image" && file.kind !== "video");
  return (
    <div className="attachments">
      {visual.length > 0 && (
        <div className={`media-grid n${Math.min(visual.length, 4)}`}>
          {visual.slice(0, 4).map((file, index) => {
            const src = file.localUrl || fileUrl(file, token);
            const extra = index === 3 && visual.length > 4 ? visual.length - 4 : 0;
            return (
              <button key={file.id} className="media-tile" onClick={() => !pending && onOpenMedia(message, file)} disabled={pending}>
                {file.kind === "image" ? <img src={src} alt={file.originalName} loading="lazy" /> : <video src={src} preload="metadata" muted playsInline />}
                {file.kind === "video" && <span className="play-badge"><Play size={22} fill="currentColor" /></span>}
                {extra > 0 && <span className="more-badge">+{extra}</span>}
              </button>
            );
          })}
          {pending && progress != null && <ProgressRing value={progress} />}
        </div>
      )}
      {others.map((file) => (file.kind === "audio"
        ? <VoicePlayer key={file.id} src={file.localUrl || fileUrl(file, token)} pending={pending} progress={progress} />
        : (
          <a key={file.id} className="file-card" href={file.localUrl || fileUrl(file, token, true)} download={file.originalName} onClick={(event) => pending && event.preventDefault()}>
            <span className="file-icon"><FileText size={22} /></span>
            <span className="file-info">
              <strong className="ellipsis">{file.originalName}</strong>
              <small>{fileSize(file.size)} · {(file.originalName.split(".").pop() || "").toUpperCase()}</small>
            </span>
            {pending && progress != null ? <ProgressRing value={progress} small /> : <Download size={18} className="file-dl" />}
          </a>
        )))}
    </div>
  );
}

function ProgressRing({ value, small }) {
  const r = small ? 10 : 20;
  const c = 2 * Math.PI * r;
  const size = (r + 4) * 2;
  return (
    <span className={`progress-ring ${small ? "small" : ""}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="track" />
        <circle cx={size / 2} cy={size / 2} r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - value)} />
      </svg>
    </span>
  );
}

const BAR_COUNT = 36;

export function VoicePlayer({ src, pending, progress }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  // Barras pseudo-aleatórias estáveis por arquivo, só para dar forma ao áudio.
  const bars = useRef(Array.from({ length: BAR_COUNT }, (_, index) => {
    let seed = 0;
    for (const char of src) seed = (seed * 33 + char.charCodeAt(0)) | 0;
    const value = Math.abs(Math.sin(seed + index * 1.7));
    return 0.25 + value * 0.75;
  })).current;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    const onMeta = () => {
      if (Number.isFinite(audio.duration)) setDuration(audio.duration);
    };
    const onTime = () => setTime(audio.currentTime);
    const onEnd = () => {
      setPlaying(false);
      setTime(0);
    };
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("ended", onEnd);
    return () => {
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("ended", onEnd);
    };
  }, []);

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      document.querySelectorAll("audio").forEach((other) => other !== audio && other.pause());
      audio.play().then(() => setPlaying(true)).catch(() => {});
    }
  }

  function seek(event) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    audio.currentTime = ((event.clientX - rect.left) / rect.width) * duration;
  }

  const ratio = duration ? time / duration : 0;

  return (
    <div className="voice">
      <audio ref={audioRef} src={src} preload="metadata" onPause={() => setPlaying(false)} />
      <button className="voice-play" onClick={toggle} disabled={pending} aria-label={playing ? "Pausar" : "Ouvir"}>
        {pending && progress != null ? <ProgressRing value={progress} small /> : playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <div className="voice-track" onClick={seek} role="slider" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)} tabIndex={0}>
        {bars.map((height, index) => (
          <i key={index} className={index / BAR_COUNT <= ratio ? "on" : ""} style={{ height: `${height * 100}%` }} />
        ))}
      </div>
      <span className="voice-time">{formatDuration(playing || time ? time : duration)}</span>
      <button
        className="voice-rate"
        onClick={() => {
          const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
          setRate(next);
          if (audioRef.current) audioRef.current.playbackRate = next;
        }}
      >
        {rate}×
      </button>
    </div>
  );
}

export function MediaIcon({ kind, size = 14 }) {
  if (kind === "image") return <ImageIcon size={size} />;
  if (kind === "video") return <Video size={size} />;
  if (kind === "audio") return <Headphones size={size} />;
  return <FileText size={size} />;
}
