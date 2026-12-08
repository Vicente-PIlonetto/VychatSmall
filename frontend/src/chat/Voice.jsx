import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Headphones,
  HeadphoneOff,
  Maximize,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PanelTopOpen,
  Phone,
  PhoneOff,
  Video as VideoIcon,
  VideoOff,
  Volume2
} from "lucide-react";
import { api } from "../lib/api.js";
import { keyLabel } from "../lib/keys.js";
import { getPrefs, setPrefs, usePrefs } from "../lib/prefs.js";
import { SHARE_PRESETS } from "../lib/shareQuality.js";
import { createRingtone } from "../lib/audio.js";
import { formatDuration } from "../lib/format.js";
import { screenShareSupported, VoiceSession } from "../lib/voice.js";
import { Avatar, IconButton, PopMenu } from "../ui/index.jsx";
import { PersonVolume, playSound, SoundboardButton } from "./Soundboard.jsx";

/* ───────────── Estado global das chamadas ───────────── */

export function useVoice({ socket, me, toast, conversations }) {
  const [rooms, setRooms] = useState({});
  const [call, setCall] = useState(null);
  const [ring, setRing] = useState(null);
  const [stageOpen, setStageOpen] = useState(false);
  const sessionRef = useRef(null);
  const iceRef = useRef(null);
  const ringtoneRef = useRef(null);
  const outgoingTimer = useRef(null);
  const [prefs] = usePrefs();
  const inCall = Boolean(call);

  // Push-to-talk: com a opção ligada, o microfone só abre enquanto a tecla está apertada.
  useEffect(() => {
    sessionRef.current?.setPushToTalk(prefs.pushToTalk);
    if (!inCall || !prefs.pushToTalk) return undefined;
    const typing = (target) => target?.closest?.("input, textarea, [contenteditable=true]");
    const down = (event) => {
      if (event.code !== prefs.pttKey || event.repeat || typing(event.target)) return;
      event.preventDefault();
      sessionRef.current?.setTalking(true);
    };
    const up = (event) => {
      if (event.code === prefs.pttKey) sessionRef.current?.setTalking(false);
    };
    const release = () => sessionRef.current?.setTalking(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [inCall, prefs.pushToTalk, prefs.pttKey]);

  const stopRingtone = () => {
    ringtoneRef.current?.stop();
    ringtoneRef.current = null;
  };

  useEffect(() => {
    if (!socket) return undefined;
    const onAll = (list) => setRooms(Object.fromEntries(list.map((room) => [room.conversationId, room])));
    const onState = (room) => setRooms((current) => {
      const next = { ...current };
      if (room.participants.length) next[room.conversationId] = room;
      else delete next[room.conversationId];
      return next;
    });
    const onRing = ({ conversationId, from, group }) => {
      if (sessionRef.current) return;
      setRing({ conversationId, from, group });
      stopRingtone();
      ringtoneRef.current = createRingtone();
      // Em grupo é só um convite: toca por pouco tempo.
      if (group) setTimeout(stopRingtone, 4000);
    };
    const onDeclined = ({ user }) => {
      toast(`${user.displayName} recusou a chamada.`);
      const session = sessionRef.current;
      if (session && session.peers.size === 0) leave();
    };
    const onKicked = ({ reason }) => {
      toast(reason);
      sessionRef.current?.close(false);
      sessionRef.current = null;
      setCall(null);
    };
    const onSound = ({ soundId }) => {
      if (sessionRef.current && !sessionRef.current.deafened) playSound(socket.auth.token, soundId);
    };
    let limitedAt = 0;
    const onSoundLimited = () => {
      if (Date.now() - limitedAt < 4000) return;
      limitedAt = Date.now();
      toast("Calma! Espere alguns segundos para tocar outro som.");
    };
    socket.on("voice:sound", onSound);
    socket.on("voice:sound-limited", onSoundLimited);
    socket.on("voice:all", onAll);
    socket.on("voice:state", onState);
    socket.on("voice:ring", onRing);
    socket.on("voice:declined", onDeclined);
    socket.on("voice:kicked", onKicked);
    return () => {
      socket.off("voice:sound", onSound);
      socket.off("voice:sound-limited", onSoundLimited);
      socket.off("voice:all", onAll);
      socket.off("voice:state", onState);
      socket.off("voice:ring", onRing);
      socket.off("voice:declined", onDeclined);
      socket.off("voice:kicked", onKicked);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  // Quem ligou desistiu: some o toque.
  useEffect(() => {
    if (ring && !rooms[ring.conversationId]) {
      setRing(null);
      stopRingtone();
    }
  }, [rooms, ring]);

  // Ligação 1:1 sem resposta em 45 s.
  useEffect(() => {
    clearTimeout(outgoingTimer.current);
    if (!call) return;
    const room = rooms[call.conversationId];
    const conversation = conversations.find((item) => item.id === call.conversationId);
    if (conversation?.type === "direct" && (room?.participants.length || 0) <= 1) {
      outgoingTimer.current = setTimeout(() => {
        toast("Ninguém atendeu.");
        leave();
      }, 45000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.conversationId, rooms[call?.conversationId || ""]?.participants.length]);

  const join = useCallback(async (conversationId) => {
    if (!socket) return;
    if (sessionRef.current?.conversationId === conversationId) {
      setStageOpen(true);
      return;
    }
    stopRingtone();
    setRing(null);
    sessionRef.current?.close();
    try {
      iceRef.current ||= (await api("/api/voice/config", { token: socket.auth.token })).iceServers;
      const session = new VoiceSession({ socket, conversationId, iceServers: iceRef.current, onChange: setCall });
      sessionRef.current = session;
      await session.start();
      session.setPushToTalk(getPrefs().pushToTalk);
    } catch (error) {
      sessionRef.current = null;
      setCall(null);
      toast(error?.name === "NotAllowedError" ? "Permita o acesso ao microfone para entrar na chamada." : error.message || "Não foi possível entrar na chamada.", "error");
    }
  }, [socket, toast]);

  function leave() {
    sessionRef.current?.close();
    sessionRef.current = null;
    setCall(null);
    setStageOpen(false);
  }

  function decline() {
    if (ring) socket?.emit("voice:decline", { conversationId: ring.conversationId });
    setRing(null);
    stopRingtone();
  }

  // Alguém começou a compartilhar: abre a janela da chamada.
  const sharingCount = (call?.peers.filter((peer) => peer.screen || peer.camera).length || 0) + (call?.camera ? 1 : 0);
  useEffect(() => {
    if (sharingCount > 0) setStageOpen(true);
  }, [sharingCount]);

  useEffect(() => () => sessionRef.current?.close(), []);

  return {
    rooms,
    call,
    ring,
    stageOpen,
    setStageOpen,
    join,
    leave,
    decline,
    dismissRing: () => {
      setRing(null);
      stopRingtone();
    },
    toggleMute: () => sessionRef.current?.setMuted(!sessionRef.current.muted),
    setUserVolume: (userId, value) => sessionRef.current?.setUserVolume(userId, value),
    setTalking: (on) => sessionRef.current?.setTalking(on),
    pttKey: keyLabel(prefs.pttKey),
    socket,
    toggleDeafen: () => sessionRef.current?.setDeafened(!sessionRef.current.deafened),
    toggleCamera: async () => {
      const session = sessionRef.current;
      if (!session) return;
      try {
        if (session.cameraStream) session.stopCamera();
        else await session.startCamera();
      } catch (error) {
        toast(error?.name === "NotAllowedError" ? "Permita o acesso à câmera." : "Câmera indisponível.", "error");
      }
    },
    setShareQuality: (quality) => {
      setPrefs({ shareQuality: quality });
      sessionRef.current?.setShareQuality(quality);
    },
    toggleShare: async () => {
      const session = sessionRef.current;
      if (!session) return;
      try {
        if (session.screenStream) session.stopShare();
        else await session.startShare({ quality: getPrefs().shareQuality, audio: getPrefs().shareAudio });
      } catch (error) {
        if (error?.name !== "NotAllowedError") toast("Não foi possível compartilhar a tela.", "error");
      }
    },
    me
  };
}

/* ───────────── Barra fixa da chamada (estilo Discord) ───────────── */

export function VoiceDock({ voice, conversations, onOpenConversation, toast }) {
  const { call, rooms } = voice;
  const [volumeFor, setVolumeFor] = useState(null);
  const [shareMenu, setShareMenu] = useState(null);
  const [now, setNow] = useState(Date.now());
  const inCall = Boolean(call);
  useEffect(() => {
    if (!inCall) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [inCall]);
  if (!call) return null;
  const conversation = conversations.find((item) => item.id === call.conversationId);
  const room = rooms[call.conversationId];
  const connecting = call.peers.some((peer) => peer.state === "connecting" || peer.state === "new");
  const alone = (room?.participants.length || 1) <= 1;
  const status = alone ? (conversation?.type === "direct" ? "chamando…" : "aguardando pessoas…") : connecting ? "conectando…" : "conectado";

  return (
    <div className="voice-dock">
      <div className="voice-dock-top">
        <span className={`voice-signal ${connecting ? "warn" : ""}`}><Volume2 size={16} /></span>
        <button className="voice-dock-title" onClick={() => onOpenConversation(call.conversationId)} title="Abrir a conversa">
          <strong>{status}</strong>
          <small className="ellipsis">{conversation?.title || "Chamada"} · {room?.startedAt ? formatDuration(Math.max(0, Math.floor((now - room.startedAt) / 1000))) : "0:00"}</small>
        </button>
        <IconButton label="Sair da chamada" className="voice-leave" onClick={voice.leave}><PhoneOff size={18} /></IconButton>
      </div>
      <div className="voice-dock-people">
        {(room?.participants || []).map((participant) => {
          const speaking = participant.socketId === undefined ? false
            : participant.user.id === voice.me.id ? call.speaking.has("self") : call.speaking.has(participant.socketId);
          return (
            <button
              key={participant.socketId}
              className={`voice-face ${speaking ? "speaking" : ""}`}
              title={participant.user.id === voice.me.id ? participant.user.displayName : `${participant.user.displayName} · ajustar volume`}
              disabled={participant.user.id === voice.me.id}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setVolumeFor({ x: rect.left, y: rect.top - 8, user: participant.user });
              }}
            >
              <Avatar src={participant.user.avatarUrl} name={participant.user.displayName} size={26} tint={participant.user.id} />
              {participant.muted && <i className="face-muted"><MicOff size={10} /></i>}
              {participant.sharing && <i className="face-live" title="Compartilhando a tela" />}
            </button>
          );
        })}
      </div>
      <div className="voice-dock-actions">
        {call.ptt && !call.muted ? (
          <IconButton
            label={`Segure para falar (ou a tecla ${voice.pttKey})`}
            className={`ptt-btn ${call.talking ? "live" : ""}`}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); voice.setTalking(true); }}
            onPointerUp={() => voice.setTalking(false)}
            onPointerCancel={() => voice.setTalking(false)}
            onContextMenu={(event) => event.preventDefault()}
          >
            <Mic size={18} />
          </IconButton>
        ) : (
          <IconButton label={call.muted ? "Ativar microfone" : "Silenciar microfone"} className={call.muted ? "off" : ""} onClick={voice.toggleMute}>
            {call.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </IconButton>
        )}
        <IconButton label={call.deafened ? "Voltar a ouvir" : "Silenciar todos (ensurdecer)"} className={call.deafened ? "off" : ""} onClick={voice.toggleDeafen}>
          {call.deafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
        </IconButton>
        <IconButton label={call.camera ? "Desligar câmera" : "Ligar câmera"} className={call.camera ? "live" : ""} onClick={voice.toggleCamera}>
          {call.camera ? <VideoIcon size={18} /> : <VideoOff size={18} />}
        </IconButton>
        {screenShareSupported() && (
          <IconButton label={call.sharing ? "Transmissão: qualidade ou parar" : "Compartilhar tela"} className={call.sharing ? "live" : ""} onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setShareMenu({ x: rect.left, y: rect.top - 8 });
          }}>
            {call.sharing ? <MonitorOff size={18} /> : <MonitorUp size={18} />}
          </IconButton>
        )}
        <SoundboardButton token={voice.socket?.auth?.token} socket={voice.socket} me={voice.me} deafened={call.deafened} toast={toast} />
        <IconButton label={voice.stageOpen ? "Esconder janela da chamada" : "Abrir janela da chamada"} className={voice.stageOpen ? "on" : ""} onClick={() => voice.setStageOpen(!voice.stageOpen)}>
          <PanelTopOpen size={18} />
        </IconButton>
      </div>
      {shareMenu && (
        <ShareMenu x={shareMenu.x} y={shareMenu.y} call={call} voice={voice} onClose={() => setShareMenu(null)} />
      )}
      {volumeFor && (
        <PersonVolume x={volumeFor.x} y={volumeFor.y} user={volumeFor.user}
          onChange={(value) => voice.setUserVolume(volumeFor.user.id, value)} onClose={() => setVolumeFor(null)} />
      )}
    </div>
  );
}

/* ───────────── Qualidade da transmissão de tela ───────────── */

function ShareMenu({ x, y, call, voice, onClose }) {
  const [prefs] = usePrefs();
  const selected = call.sharing ? call.shareQuality : prefs.shareQuality;
  return (
    <PopMenu x={x} y={y} onClose={onClose} className="share-menu">
      <strong className="share-menu-title">{call.sharing ? "qualidade da transmissão" : "compartilhar tela"}</strong>
      <div role="radiogroup" aria-label="Qualidade">
        {SHARE_PRESETS.map((preset) => (
          <button key={preset.id} role="radio" aria-checked={selected === preset.id} className={`share-option ${selected === preset.id ? "on" : ""}`}
            onClick={() => (call.sharing ? voice.setShareQuality(preset.id) : setPrefs({ shareQuality: preset.id }))}>
            <span className="share-radio" />
            <span><strong>{preset.label}</strong><small>{preset.hint}</small></span>
          </button>
        ))}
      </div>
      {!call.sharing && (
        <label className="share-audio">
          <input type="checkbox" checked={prefs.shareAudio} onChange={() => setPrefs({ shareAudio: !prefs.shareAudio })} />
          Transmitir o som do PC (Chrome/Edge no Windows)
        </label>
      )}
      {(call.peers.length || 0) > 2 && <p className="muted small-hint">Com {call.peers.length} pessoas assistindo, a qualidade é dividida para caber na sua internet.</p>}
      <button className={`btn ${call.sharing ? "danger" : "primary"} share-go`} onClick={() => { onClose(); voice.toggleShare(); }}>
        {call.sharing ? <><MonitorOff size={16} /> Parar de compartilhar</> : <><MonitorUp size={16} /> Compartilhar</>}
      </button>
    </PopMenu>
  );
}

/* ───────────── Janela flutuante: participantes e telas ───────────── */

function Video({ stream, muted = true, className = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />;
}

export function CallStage({ voice, conversations }) {
  const { call, rooms } = voice;
  const [pos, setPos] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("vychat_stage")) || null;
    } catch {
      return null;
    }
  });
  const [focus, setFocus] = useState(null);
  const ref = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    if (pos) localStorage.setItem("vychat_stage", JSON.stringify(pos));
  }, [pos]);

  if (!call || !voice.stageOpen) return null;
  const room = rooms[call.conversationId];
  const conversation = conversations.find((item) => item.id === call.conversationId);
  const screens = [
    ...(call.localScreen ? [{ id: "self", user: voice.me, stream: call.localScreen, mine: true }] : []),
    ...call.peers.filter((peer) => peer.screen).map((peer) => ({ id: peer.socketId, user: peer.user, stream: peer.screen }))
  ];
  const main = screens.find((screen) => screen.id === focus) || screens[0];

  function onPointerDown(event) {
    if (event.target.closest("button")) return;
    const rect = ref.current.getBoundingClientRect();
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event) {
    if (!drag.current) return;
    const rect = ref.current.getBoundingClientRect();
    setPos({
      x: Math.min(window.innerWidth - 120, Math.max(0, event.clientX - drag.current.dx)),
      y: Math.min(window.innerHeight - 60, Math.max(0, event.clientY - drag.current.dy)),
      w: rect.width,
      h: rect.height
    });
  }
  function onPointerUp() {
    drag.current = null;
  }

  const style = pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto", width: pos.w, height: pos.h } : undefined;

  return (
    <section className={`call-stage ${screens.length ? "has-screen" : ""}`} ref={ref} style={style} aria-label="Janela da chamada">
      <header className="stage-bar" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
        <Volume2 size={16} />
        <strong className="ellipsis">{conversation?.title || "Chamada"}</strong>
        <span className="stage-count">{room?.participants.length || 1}</span>
        {main && (
          <IconButton label="Tela cheia" className="tiny" onClick={() => ref.current.querySelector(".stage-main video")?.requestFullscreen?.()}>
            <Maximize size={15} />
          </IconButton>
        )}
        <IconButton label="Minimizar" className="tiny" onClick={() => voice.setStageOpen(false)}><Minimize2 size={15} /></IconButton>
      </header>
      {main && (
        <div className="stage-main">
          <Video stream={main.stream} />
          <span className="stage-label">{main.mine ? "Sua tela" : `Tela de ${main.user.displayName.split(" ")[0]}`}</span>
        </div>
      )}
      <div className="stage-tiles">
        {(room?.participants || []).map((participant) => {
          const isMe = participant.user.id === voice.me.id;
          const peer = call.peers.find((item) => item.socketId === participant.socketId);
          const speaking = isMe ? call.speaking.has("self") : call.speaking.has(participant.socketId);
          const screenId = isMe ? "self" : participant.socketId;
          const hasScreen = screens.some((screen) => screen.id === screenId);
          return (
            <button
              key={participant.socketId}
              className={`stage-tile ${speaking ? "speaking" : ""} ${main?.id === screenId ? "on" : ""}`}
              onClick={() => hasScreen && setFocus(screenId)}
              title={hasScreen ? "Ver a tela" : participant.user.displayName}
            >
              {(() => {
                const cam = isMe ? call.localCamera : peer?.camera;
                return cam
                  ? <Video stream={cam} className={`tile-video ${isMe ? "mirror" : ""}`} />
                  : <Avatar src={participant.user.avatarUrl} name={participant.user.displayName} size={44} tint={participant.user.id} />;
              })()}
              <span className="ellipsis">{isMe ? "Você" : participant.user.displayName.split(" ")[0]}</span>
              <span className="tile-icons">
                {participant.muted && <MicOff size={13} />}
                {participant.deafened && <HeadphoneOff size={13} />}
                {hasScreen && <em>AO VIVO</em>}
                {!isMe && peer && peer.state !== "connected" && <small>{peer.state === "failed" ? "sem conexão" : "conectando…"}</small>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ───────────── Chamada recebida (1:1) ───────────── */

export function RingCard({ voice }) {
  const { ring } = voice;
  if (!ring) return null;
  if (ring.group) {
    return (
      <div className="call-card phase-incoming group-invite" role="dialog" aria-label="Convite para chamada">
        <div className="call-avatar">
          <i className="ring r1" />
          <Avatar src={ring.group.avatarUrl} name={ring.group.title} size={60} tint={ring.conversationId} />
        </div>
        <strong className="ellipsis">{ring.group.title}</strong>
        <span className="call-status">{ring.from.displayName} iniciou uma chamada de voz</span>
        <div className="call-actions invite-actions">
          <button className="btn ghost-light" onClick={voice.dismissRing}>Agora não</button>
          <button className="btn join" onClick={() => voice.join(ring.conversationId)}><Phone size={17} /> Entrar</button>
        </div>
      </div>
    );
  }
  return (
    <div className="call-card phase-incoming" role="dialog" aria-label="Chamada recebida">
      <div className="call-avatar">
        <i className="ring r1" /><i className="ring r2" />
        <Avatar src={ring.from.avatarUrl} name={ring.from.displayName} size={72} tint={ring.from.id} />
      </div>
      <strong>{ring.from.displayName}</strong>
      <span className="call-status">Chamada de voz</span>
      <div className="call-actions">
        <button className="call-btn decline" aria-label="Recusar" onClick={voice.decline}><PhoneOff size={22} /></button>
        <button className="call-btn accept" aria-label="Atender" onClick={() => voice.join(ring.conversationId)}><Phone size={22} /></button>
      </div>
    </div>
  );
}

/* ───────────── Botão do cabeçalho da conversa ───────────── */

export function CallButton({ voice, conversation }) {
  const room = voice.rooms[conversation.id];
  const inThis = voice.call?.conversationId === conversation.id;
  const count = room?.participants.length || 0;
  if (inThis) {
    return (
      <button className="call-pill in" onClick={() => voice.setStageOpen(!voice.stageOpen)} title="Abrir a janela da chamada">
        <Volume2 size={16} /> <span>na chamada</span>
      </button>
    );
  }
  if (count > 0) {
    return (
      <button className="call-pill live" onClick={() => voice.join(conversation.id)} title="Entrar na chamada">
        <i className="live-dot" /> <span>{count} na chamada · entrar</span>
      </button>
    );
  }
  return (
    <IconButton label={conversation.type === "group" ? "Iniciar chamada de voz" : "Ligar"} onClick={() => voice.join(conversation.id)}>
      <Phone size={20} />
    </IconButton>
  );
}
