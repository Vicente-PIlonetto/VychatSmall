import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { BarChart3, CalendarClock, Crop, FileText, Gamepad2, Image as ImageIcon, Mic, Paperclip, Pencil, Send, Smile, Square, Trash2, X, Users } from "lucide-react";
import EmojiPicker from "../ui/EmojiPicker.jsx";
import { startRecorder } from "../lib/audio.js";
import { fileSize, formatDuration, nameColor } from "../lib/format.js";
import { Avatar, IconButton, MenuItem, PopMenu } from "../ui/index.jsx";
import { GameDialog, PollDialog, ScheduleDialog, ScheduledBar } from "./Extras.jsx";
import { EVERYONE, mentionCandidates } from "../lib/mentions.js";
import { getPrefs } from "../lib/prefs.js";
import { MediaIcon, plainText, VoicePlayer } from "./Message.jsx";
import ImageEditor from "./ImageEditor.jsx";
import { isEditableImage } from "../lib/crop.js";
import { drafts } from "../lib/draftSync.js";

// Rascunhos por conversa, mantidos enquanto a aba estiver aberta (como no WhatsApp).
const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

const Composer = forwardRef(function Composer({ startDialog = null, onDialogStarted, members = [], isGroup = false, token, conversationId, meId, socket, replyTo, editing, onCancelContext, onSend, onEdit, onEditLast, toast }, ref) {
  const [text, setText] = useState(() => drafts.get(conversationId) || "");
  const [files, setFiles] = useState([]);
  const [editingImage, setEditingImage] = useState(null);
  const [recording, setRecording] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState(() => Array(28).fill(0.1));
  const [voiceDraft, setVoiceDraft] = useState(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mention, setMention] = useState(null);
  const [attachMenu, setAttachMenu] = useState(null);
  const [dialog, setDialog] = useState(startDialog);
  useEffect(() => {
    if (startDialog) onDialogStarted?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [scheduledVersion, setScheduledVersion] = useState(0);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const typingRef = useRef({ sent: 0, timer: null });
  const recordTimer = useRef(null);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    addFiles: (list, options) => addFiles(list, options),
    setText: (value) => {
      setText(value);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(value.length, value.length);
      });
    }
  }));

  useEffect(() => {
    if (!isTouch()) inputRef.current?.focus();
    return () => {
      stopTyping();
      if (recordTimer.current) {
        clearInterval(recordTimer.current);
        socket?.emit("typing", { conversationId, recording: false });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editing) drafts.set(conversationId, text);
  }, [text, conversationId, editing]);

  // Rascunho digitado em outro aparelho chega aqui.
  useEffect(() => drafts.subscribe((id, value, remote) => {
    if (remote && id === conversationId && !editing) setText(value);
  }), [conversationId, editing]);

  useEffect(() => {
    if (replyTo || editing) inputRef.current?.focus();
  }, [replyTo, editing]);

  // Auto-altura do campo de texto.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  function emitTyping() {
    const now = Date.now();
    if (now - typingRef.current.sent > 2500) {
      socket?.emit("typing", { conversationId, typing: true });
      typingRef.current.sent = now;
    }
    clearTimeout(typingRef.current.timer);
    typingRef.current.timer = setTimeout(stopTyping, 3500);
  }

  function stopTyping() {
    clearTimeout(typingRef.current.timer);
    if (typingRef.current.sent) socket?.emit("typing", { conversationId, typing: false });
    typingRef.current.sent = 0;
  }

  function addFiles(list, { edit = false } = {}) {
    const incoming = [...list].filter(Boolean);
    if (!incoming.length) return;
    // Uma foto só, solta na conversa: já abre o editor.
    if (edit && incoming.length === 1 && isEditableImage(incoming[0])) {
      const [one] = incoming;
      const existing = files.findIndex(({ file }) => `${file.name}:${file.size}:${file.type}` === `${one.name}:${one.size}:${one.type}`);
      const index = existing >= 0 ? existing : files.length;
      if (index < 10) setEditingImage(index);
    }
    setFiles((current) => {
      const seen = new Set(current.map(({ file }) => `${file.name}:${file.size}:${file.type}`));
      const fresh = incoming
        .filter((file) => !seen.has(`${file.name}:${file.size}:${file.type}`))
        .map((file) => ({ file, url: file.type.startsWith("image/") || file.type.startsWith("video/") ? URL.createObjectURL(file) : null }));
      return [...current, ...fresh].slice(0, 10);
    });
    inputRef.current?.focus();
  }

  function submit() {
    if (editing) {
      if (!text.trim()) return;
      onEdit(editing, text.trim());
      setText(drafts.get(conversationId) || "");
      return;
    }
    if (!text.trim() && files.length === 0) return;
    onSend({ text: text.replace(/\s+$/u, ""), files: files.map(({ file }) => file), replyTo });
    setText("");
    drafts.clear(conversationId);
    files.forEach(({ url }) => url && URL.revokeObjectURL(url));
    setFiles([]);
    stopTyping();
    // O foco nunca sai do campo ao enviar.
    inputRef.current?.focus();
  }

  const mentionMatches = mention ? mentionCandidates(members, mention.query, { group: isGroup }) : [];

  function detectMention(el) {
    if (!members.length) return setMention(null);
    const before = el.value.slice(0, el.selectionStart);
    const match = before.match(/(^|\s)@([\w.-]*)$/u);
    if (!match) return setMention(null);
    setMention({ query: match[2], start: el.selectionStart - match[2].length - 1, index: 0 });
  }

  function chooseMention(member) {
    const el = inputRef.current;
    const end = el.selectionStart;
    const next = `${text.slice(0, mention.start)}@${member.username} ${text.slice(end)}`;
    setText(next);
    setMention(null);
    const caret = mention.start + member.username.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  function onKeyDown(event) {
    if (mention && mentionMatches.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setMention({ ...mention, index: (mention.index + delta + mentionMatches.length) % mentionMatches.length });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        chooseMention(mentionMatches[mention.index] || mentionMatches[0]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !isTouch() && getPrefs().enterToSend) {
      event.preventDefault();
      submit();
      return;
    }
    if (event.key === "Escape" && emojiOpen) {
      event.preventDefault();
      setEmojiOpen(false);
      return;
    }
    if (event.key === "Escape" && (replyTo || editing || files.length)) {
      event.preventDefault();
      if (editing) setText(drafts.get(conversationId) || "");
      if (files.length) setFiles([]);
      onCancelContext();
      return;
    }
    if (event.key === "ArrowUp" && !text && !editing) {
      if (onEditLast()) event.preventDefault();
    }
  }

  function onPaste(event) {
    const pasted = [...(event.clipboardData?.files || [])];
    if (pasted.length) {
      event.preventDefault();
      addFiles(pasted);
    }
  }

  async function startRecording() {
    try {
      const recorder = await startRecorder();
      setRecording(recorder);
      setSeconds(0);
      socket?.emit("typing", { conversationId, recording: true });
      const started = Date.now();
      let pinged = started;
      recordTimer.current = setInterval(() => {
        // Quem está do outro lado apaga o aviso depois de 6 s sem notícia: renova enquanto grava.
        if (Date.now() - pinged > 3500) {
          pinged = Date.now();
          socket?.emit("typing", { conversationId, recording: true });
        }
        setSeconds(Math.floor((Date.now() - started) / 1000));
        setLevels((current) => [...current.slice(1), Math.max(0.08, recorder.level())]);
      }, 120);
    } catch (error) {
      toast(error?.name === "NotAllowedError" ? "Permita o acesso ao microfone para gravar." : error.message || "Não foi possível acessar o microfone.", "error");
    }
  }

  // Para a gravação: send=true envia direto, false descarta, "review" deixa ouvir antes.
  function finishRecording(mode) {
    clearInterval(recordTimer.current);
    recordTimer.current = null;
    socket?.emit("typing", { conversationId, recording: false });
    if (!recording) return;
    if (mode === false) {
      recording.cancel();
      setRecording(null);
      return;
    }
    const blob = recording.stop();
    setRecording(null);
    if (seconds < 1) {
      toast("Grave por pelo menos 1 segundo.");
      return;
    }
    const file = new File([blob], `audio-${Date.now()}.wav`, { type: "audio/wav" });
    if (mode === "review") {
      setVoiceDraft({ file, url: URL.createObjectURL(blob), seconds });
      return;
    }
    onSend({ text: "", files: [file], replyTo });
  }

  function discardVoice() {
    if (voiceDraft?.url) URL.revokeObjectURL(voiceDraft.url);
    setVoiceDraft(null);
  }

  function sendVoice() {
    if (!voiceDraft) return;
    onSend({ text: "", files: [voiceDraft.file], replyTo });
    setVoiceDraft(null);
  }

  function insertEmoji(value) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + value + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + value.length, start + value.length);
    });
  }

  const hasContent = text.trim() || files.length > 0;

  return (
    <div className="composer-wrap">
      {(replyTo || editing) && (
        <div className="composer-context">
          {editing ? (
            <div className="context-card edit">
              <Pencil size={16} />
              <div>
                <strong>Editando</strong>
                <span className="ellipsis">{plainText(editing.content)}</span>
              </div>
            </div>
          ) : (
            <div className="context-card" style={{ "--quote-color": nameColor(replyTo.senderId) }}>
              <div>
                <strong>{replyTo.senderId === meId ? "Você" : replyTo.senderName}</strong>
                <span className="ellipsis">
                  {replyTo.attachments?.[0] && <MediaIcon kind={replyTo.attachments[0].kind} />}{" "}
                  {replyTo.kind === "sticker" ? "Figurinha" : plainText(replyTo.content) || { image: "Foto", video: "Vídeo", audio: "Mensagem de voz", file: replyTo.attachments?.[0]?.originalName }[replyTo.attachments?.[0]?.kind]}
                </span>
              </div>
              {replyTo.kind === "sticker" && <img className="is-sticker" src={replyTo.content} alt="" />}
              {replyTo.attachments?.[0]?.kind === "image" && replyTo.attachments[0].previewSrc && <img src={replyTo.attachments[0].previewSrc} alt="" />}
            </div>
          )}
          <IconButton label="Cancelar" onClick={() => {
            if (editing) setText(drafts.get(conversationId) || "");
            onCancelContext();
          }}><X size={18} /></IconButton>
        </div>
      )}

      {files.length > 0 && (
        <div className="tray">
          {files.map(({ file, url }, index) => (
            <div key={`${file.name}-${index}`} className="tray-item">
              {url && file.type.startsWith("image/") ? (
                isEditableImage(file) ? (
                  <button className="tray-edit" onClick={() => setEditingImage(index)} aria-label="Editar imagem" title="Editar / cortar">
                    <img src={url} alt="" />
                    <span><Crop size={14} /></span>
                  </button>
                ) : <img src={url} alt="" />
              ) : url ? <video src={url} muted /> : (
                <span className="tray-file"><FileText size={22} /><small className="ellipsis">{file.name}</small><small>{fileSize(file.size)}</small></span>
              )}
              <button className="tray-remove" aria-label="Remover" onClick={() => {
                if (url) URL.revokeObjectURL(url);
                setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
              }}><X size={14} /></button>
            </div>
          ))}
          <button className="tray-add" onClick={() => fileRef.current?.click()} aria-label="Adicionar mais arquivos">+</button>
        </div>
      )}

      {editingImage !== null && files[editingImage] && (
        <ImageEditor
          file={files[editingImage].file}
          onCancel={() => setEditingImage(null)}
          onSave={(edited) => {
            const index = editingImage;
            setFiles((current) => current.map((item, itemIndex) => {
              if (itemIndex !== index) return item;
              if (item.url) URL.revokeObjectURL(item.url);
              return { file: edited, url: URL.createObjectURL(edited) };
            }));
            setEditingImage(null);
            inputRef.current?.focus();
          }}
        />
      )}

      <ScheduledBar token={token} conversationId={conversationId} version={scheduledVersion} toast={toast} />

      {attachMenu && (
        <PopMenu x={attachMenu.x} y={attachMenu.y} onClose={() => setAttachMenu(null)}>
          <MenuItem icon={<ImageIcon size={17} />} onClick={() => { setAttachMenu(null); fileRef.current?.click(); }}>Fotos e arquivos</MenuItem>
          <MenuItem icon={<BarChart3 size={17} />} onClick={() => { setAttachMenu(null); setDialog("poll"); }}>Enquete</MenuItem>
          <MenuItem icon={<Gamepad2 size={17} />} onClick={() => { setAttachMenu(null); setDialog("game"); }}>Bora jogar?</MenuItem>
          <MenuItem icon={<CalendarClock size={17} />} onClick={() => { setAttachMenu(null); setDialog("schedule"); }}>Agendar mensagem</MenuItem>
        </PopMenu>
      )}
      {dialog === "game" && <GameDialog token={token} conversationId={conversationId} onClose={() => setDialog(null)} toast={toast} />}
      {dialog === "poll" && <PollDialog token={token} conversationId={conversationId} onClose={() => setDialog(null)} toast={toast} />}
      {dialog === "schedule" && (
        <ScheduleDialog
          token={token}
          conversationId={conversationId}
          initialText={text}
          onScheduled={() => {
            setText("");
            drafts.clear(conversationId);
            setScheduledVersion((value) => value + 1);
          }}
          onClose={() => setDialog(null)}
          toast={toast}
        />
      )}

      {mention && mentionMatches.length > 0 && (
        <div className="mention-popup" role="listbox">
          {mentionMatches.map((member, index) => (
            <button
              key={member.id}
              role="option"
              aria-selected={index === mention.index}
              className={index === mention.index ? "on" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseMention(member)}
            >
              {member === EVERYONE
                ? <span className="mention-everyone"><Users size={17} /></span>
                : <Avatar src={member.avatarUrl} name={member.displayName} size={30} tint={member.id} />}
              <strong className="ellipsis">{member.displayName}</strong>
              <small>@{member.username}</small>
            </button>
          ))}
        </div>
      )}

      {emojiOpen && !recording && !voiceDraft && (
        <div className="composer-emoji">
          <EmojiPicker
            mode="insert"
            onPick={insertEmoji}
            token={token}
            toast={toast}
            onSticker={(url) => {
              setEmojiOpen(false);
              onSend({ sticker: url, replyTo });
              inputRef.current?.focus();
            }}
          />
        </div>
      )}

      {voiceDraft ? (
        <div className="composer review">
          <IconButton label="Apagar áudio" className="danger" onClick={discardVoice}><Trash2 size={20} /></IconButton>
          <div className="voice-review"><VoicePlayer src={voiceDraft.url} /></div>
          <button className="send-btn" aria-label="Enviar áudio" onClick={sendVoice}><Send size={20} /></button>
        </div>
      ) : recording ? (
        <div className="composer recording">
          <IconButton label="Descartar áudio" className="danger" onClick={() => finishRecording(false)}><Trash2 size={20} /></IconButton>
          <span className="rec-dot" />
          <span className="rec-time">{formatDuration(seconds)}</span>
          <span className="rec-levels" aria-hidden="true">
            {levels.map((level, index) => <i key={index} style={{ height: `${Math.round(level * 100)}%` }} />)}
          </span>
          <IconButton label="Parar e ouvir" className="stop-btn" onClick={() => finishRecording("review")}><Square size={16} fill="currentColor" /></IconButton>
          <button className="send-btn" aria-label="Enviar áudio" onClick={() => finishRecording(true)}><Send size={20} /></button>
        </div>
      ) : (
        <div className="composer">
          <input ref={fileRef} type="file" multiple hidden onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }} />
          <IconButton label="Emojis" className={emojiOpen ? "on" : ""} onClick={() => setEmojiOpen(!emojiOpen)}><Smile size={21} /></IconButton>
          {!editing && <IconButton label="Anexar" onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setAttachMenu({ x: rect.left, y: rect.top - 8 });
          }}><Paperclip size={21} /></IconButton>}
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={editing ? "Edite a mensagem" : files.length ? "Legenda (opcional)" : "Mensagem"}
            onChange={(event) => {
              setText(event.target.value);
              if (event.target.value) emitTyping();
              else stopTyping();
              detectMention(event.target);
            }}
            onClick={(event) => detectMention(event.target)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={stopTyping}
          />
          {hasContent || editing ? (
            <button className="send-btn pop" aria-label={editing ? "Salvar edição" : "Enviar"} title={editing ? undefined : "Enviar (botão direito: agendar)"} onContextMenu={(event) => {
              if (editing || !text.trim()) return;
              event.preventDefault();
              setDialog("schedule");
            }} onMouseDown={(event) => event.preventDefault()} onClick={() => {
              setEmojiOpen(false);
              submit();
            }}>
              <Send size={20} />
            </button>
          ) : (
            <button className="send-btn mic pop" aria-label="Gravar áudio" onClick={() => {
              setEmojiOpen(false);
              startRecording();
            }}><Mic size={21} /></button>
          )}
        </div>
      )}
    </div>
  );
});

export default Composer;
