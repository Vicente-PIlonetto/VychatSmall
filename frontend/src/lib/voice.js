import { getVolume, setVolume, volumePlan } from "./volumes.js";
import { contentHintFor, displayConstraints, senderEncoding } from "./shareQuality.js";
/*
 * Sessão de voz em malha (cada participante conecta direto com os outros).
 * Usa "perfect negotiation" para permitir ligar/desligar o compartilhamento de
 * tela no meio da chamada sem colisão de ofertas.
 */

export function screenShareSupported() {
  return Boolean(navigator.mediaDevices?.getDisplayMedia) && !/android|iphone|ipad/i.test(navigator.userAgent);
}

export class VoiceSession {
  constructor({ socket, conversationId, iceServers, onChange }) {
    this.socket = socket;
    this.conversationId = conversationId;
    this.iceServers = iceServers;
    this.onChange = onChange;
    this.peers = new Map();
    this.localStream = null;
    this.screenStream = null;
    this.cameraStream = null;
    this.muted = false;
    this.deafened = false;
    this.ptt = false;
    this.talking = false;
    this.closed = false;
    this.audioContext = null;
    this.meters = new Map();
    this.speaking = new Set();
    this.handlers = {
      "voice:signal": (payload) => this.handleSignal(payload),
      "voice:peer-left": ({ socketId }) => this.removePeer(socketId)
    };
  }

  emitChange() {
    if (!this.closed) this.onChange?.(this.snapshot());
  }

  snapshot() {
    return {
      conversationId: this.conversationId,
      muted: this.muted,
      deafened: this.deafened,
      ptt: this.ptt,
      talking: this.talking,
      sharing: Boolean(this.screenStream),
      shareQuality: this.shareQuality || "balanced",
      localScreen: this.screenStream,
      camera: Boolean(this.cameraStream),
      localCamera: this.cameraStream,
      speaking: new Set(this.speaking),
      peers: [...this.peers.values()].map((peer) => ({
        socketId: peer.socketId,
        user: peer.user,
        screen: peer.screenStream,
        camera: peer.cameraStream,
        state: peer.pc.connectionState
      }))
    };
  }

  async start() {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    this.meter("self", this.localStream);
    Object.entries(this.handlers).forEach(([event, handler]) => this.socket.on(event, handler));
    const reply = await new Promise((resolve) => this.socket.emit("voice:join", { conversationId: this.conversationId }, resolve));
    if (reply?.error) {
      this.close(false);
      throw new Error(reply.error);
    }
    this.startedAt = reply.startedAt;
    // Quem chega inicia a conexão com cada um que já está na sala.
    reply.peers.forEach(({ socketId, user }) => this.ensurePeer(socketId, user));
    this.emitChange();
  }

  send(to, data) {
    this.socket.emit("voice:signal", { to, data });
  }

  ensurePeer(socketId, user) {
    let peer = this.peers.get(socketId);
    if (peer) return peer;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    peer = {
      socketId,
      user,
      pc,
      polite: this.socket.id > socketId,
      makingOffer: false,
      ignoreOffer: false,
      screenStreamId: null,
      screenStream: null,
      cameraStreamId: null,
      cameraStream: null,
      cameraSenders: [],
      audio: new Audio(),
      screenAudio: null,
      screenSenders: []
    };
    peer.audio.autoplay = true;
    this.applyVolume(peer);
    this.peers.set(socketId, peer);

    this.localStream?.getTracks().forEach((track) => pc.addTrack(track, this.localStream));
    if (this.screenStream) {
      this.addScreenTo(peer);
      // Mais gente assistindo: a taxa de cada cópia muda.
      this.peers.forEach((other) => other !== peer && this.tuneScreenSenders(other));
    }
    if (this.cameraStream) this.addCameraTo(peer);

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.send(socketId, { description: pc.localDescription });
      } catch {
        // a próxima negociação corrige
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => candidate && this.send(socketId, { candidate });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce?.();
      this.emitChange();
    };
    pc.ontrack = ({ track, streams }) => {
      const stream = streams[0] || new MediaStream([track]);
      if (stream.id === peer.cameraStreamId) {
        peer.cameraStream = stream;
        track.onended = () => this.clearRemoteCamera(peer);
      } else if (stream.id === peer.screenStreamId || track.kind === "video") {
        peer.screenStreamId = stream.id;
        peer.screenStream = stream;
        if (track.kind === "audio") {
          peer.screenAudio ||= new Audio();
          peer.screenAudio.autoplay = true;
          peer.screenAudio.muted = this.deafened;
          peer.screenAudio.volume = Math.min(1, getVolume(peer.user?.id));
          peer.screenAudio.srcObject = stream;
        }
        track.onended = () => this.clearRemoteScreen(peer);
      } else {
        peer.audio.srcObject = stream;
        peer.audio.play?.().catch(() => {});
        this.applyVolume(peer);
        this.meter(socketId, stream);
      }
      this.emitChange();
    };
    this.emitChange();
    return peer;
  }

  clearRemoteCamera(peer) {
    peer.cameraStream = null;
    peer.cameraStreamId = null;
    this.emitChange();
  }

  clearRemoteScreen(peer) {
    peer.screenStream = null;
    peer.screenStreamId = null;
    if (peer.screenAudio) peer.screenAudio.srcObject = null;
    this.emitChange();
  }

  async handleSignal({ from, user, data }) {
    if (this.closed) return;
    const peer = this.ensurePeer(from, user);
    const { pc } = peer;
    try {
      if (data.cameraStream !== undefined) {
        if (data.cameraStream) peer.cameraStreamId = data.cameraStream;
        else this.clearRemoteCamera(peer);
        return;
      }
      if (data.screenStream !== undefined) {
        if (data.screenStream) peer.screenStreamId = data.screenStream;
        else this.clearRemoteScreen(peer);
        return;
      }
      if (data.description) {
        const collision = data.description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          await pc.setLocalDescription();
          this.send(from, { description: pc.localDescription });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (error) {
          if (!peer.ignoreOffer) throw error;
        }
      }
    } catch {
      // sinalização fora de ordem: ignorada, a renegociação seguinte resolve
    }
  }

  removePeer(socketId) {
    const peer = this.peers.get(socketId);
    if (!peer) return;
    peer.pc.close();
    peer.audio.srcObject = null;
    if (peer.screenAudio) peer.screenAudio.srcObject = null;
    this.meters.get(socketId)?.disconnect?.();
    peer.gainSource?.disconnect();
    peer.gain?.disconnect();
    this.meters.delete(socketId);
    this.speaking.delete(socketId);
    this.peers.delete(socketId);
    if (this.screenStream) this.peers.forEach((other) => this.tuneScreenSenders(other));
    this.emitChange();
  }

  setMuted(muted) {
    this.muted = muted;
    this.applyMic();
    this.socket.emit("voice:update", { muted });
    this.emitChange();
  }

  /** Volume de uma pessoa (0 a 1), lembrado neste aparelho. */
  setUserVolume(userId, value) {
    const volume = setVolume(userId, value);
    this.peers.forEach((peer) => {
      if (peer.user?.id !== userId) return;
      this.applyVolume(peer);
      if (peer.screenAudio) peer.screenAudio.volume = Math.min(1, volume);
    });
    return volume;
  }

  /** Aplica o volume da pessoa: até 100% no elemento, acima disso com ganho (Web Audio). */
  applyVolume(peer) {
    const plan = volumePlan(getVolume(peer.user?.id), this.deafened, Boolean(peer.gain));
    if (plan.gain !== null && !peer.gain && peer.audio.srcObject) {
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.audioContext ||= new AudioContext();
        this.audioContext.resume?.();
        peer.gainSource = this.audioContext.createMediaStreamSource(peer.audio.srcObject);
        peer.gain = this.audioContext.createGain();
        peer.gainSource.connect(peer.gain).connect(this.audioContext.destination);
      } catch {
        peer.gain = null;
      }
    }
    if (plan.gain !== null && !peer.gain) {
      // Sem Web Audio (ou ainda sem áudio): fica no máximo do elemento.
      peer.audio.volume = 1;
      peer.audio.muted = this.deafened;
      return;
    }
    peer.audio.volume = plan.elementVolume;
    peer.audio.muted = plan.elementMuted;
    if (peer.gain) peer.gain.gain.value = plan.gain;
  }

  /** Microfone aberto = não silenciado e, no push-to-talk, segurando a tecla. */
  applyMic() {
    const open = !this.muted && (!this.ptt || this.talking);
    this.localStream?.getAudioTracks().forEach((track) => { track.enabled = open; });
  }

  setPushToTalk(on) {
    this.ptt = Boolean(on);
    this.talking = false;
    this.applyMic();
    this.emitChange();
  }

  setTalking(on) {
    if (!this.ptt || this.talking === Boolean(on)) return;
    this.talking = Boolean(on);
    this.applyMic();
    this.emitChange();
  }

  setDeafened(deafened) {
    this.deafened = deafened;
    this.peers.forEach((peer) => {
      this.applyVolume(peer);
      if (peer.screenAudio) peer.screenAudio.muted = deafened;
    });
    // Como no Discord: ensurdecer também silencia o microfone.
    if (deafened && !this.muted) this.setMuted(true);
    this.socket.emit("voice:update", { deafened });
    this.emitChange();
  }

  addScreenTo(peer) {
    this.send(peer.socketId, { screenStream: this.screenStream.id });
    peer.screenSenders = this.screenStream.getTracks().map((track) => peer.pc.addTrack(track, this.screenStream));
    this.tuneScreenSenders(peer);
  }

  /** Aplica a taxa e o fps do perfil no envio da tela (tenta de novo até a negociação terminar). */
  tuneScreenSenders(peer, attempt = 0) {
    const encoding = senderEncoding(this.shareQuality, this.peers.size);
    const pending = (peer.screenSenders || []).filter((sender) => sender.track?.kind === "video").map(async (sender) => {
      const params = sender.getParameters();
      if (!params.encodings?.length) throw new Error("ainda sem encodings");
      params.encodings[0].maxBitrate = encoding.maxBitrate;
      params.encodings[0].maxFramerate = encoding.maxFramerate;
      params.degradationPreference = contentHintFor(this.shareQuality) === "detail" ? "maintain-resolution" : "maintain-framerate";
      await sender.setParameters(params);
    });
    Promise.all(pending).catch(() => {
      if (attempt < 8 && this.screenStream) setTimeout(() => this.tuneScreenSenders(peer, attempt + 1), 750);
    });
  }

  /** Troca a qualidade no meio da transmissão. */
  async setShareQuality(quality) {
    this.shareQuality = quality;
    const track = this.screenStream?.getVideoTracks()[0];
    if (!track) return this.emitChange();
    track.contentHint = contentHintFor(quality);
    await track.applyConstraints(displayConstraints(quality, false).video).catch(() => {});
    this.peers.forEach((peer) => this.tuneScreenSenders(peer));
    this.emitChange();
  }

  async startShare({ quality = "balanced", audio = true } = {}) {
    if (this.screenStream) return;
    this.shareQuality = quality;
    const stream = await navigator.mediaDevices.getDisplayMedia({ ...displayConstraints(quality, audio), systemAudio: audio ? "include" : "exclude" });
    this.screenStream = stream;
    stream.getVideoTracks()[0].contentHint = contentHintFor(quality);
    stream.getVideoTracks()[0].onended = () => this.stopShare();
    this.peers.forEach((peer) => this.addScreenTo(peer));
    this.socket.emit("voice:update", { sharing: true });
    this.emitChange();
  }

  addCameraTo(peer) {
    this.send(peer.socketId, { cameraStream: this.cameraStream.id });
    peer.cameraSenders = this.cameraStream.getTracks().map((track) => peer.pc.addTrack(track, this.cameraStream));
  }

  async startCamera() {
    if (this.cameraStream) return;
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }, audio: false });
    this.cameraStream = stream;
    stream.getVideoTracks()[0].onended = () => this.stopCamera();
    this.peers.forEach((peer) => this.addCameraTo(peer));
    this.socket.emit("voice:update", { camera: true });
    this.emitChange();
  }

  stopCamera() {
    if (!this.cameraStream) return;
    this.peers.forEach((peer) => {
      peer.cameraSenders.forEach((sender) => {
        try {
          peer.pc.removeTrack(sender);
        } catch {
          // conexão já fechada
        }
      });
      peer.cameraSenders = [];
      this.send(peer.socketId, { cameraStream: null });
    });
    this.cameraStream.getTracks().forEach((track) => track.stop());
    this.cameraStream = null;
    this.socket.emit("voice:update", { camera: false });
    this.emitChange();
  }

  stopShare() {
    if (!this.screenStream) return;
    this.peers.forEach((peer) => {
      peer.screenSenders.forEach((sender) => {
        try {
          peer.pc.removeTrack(sender);
        } catch {
          // conexão já fechada
        }
      });
      peer.screenSenders = [];
      this.send(peer.socketId, { screenStream: null });
    });
    this.screenStream.getTracks().forEach((track) => track.stop());
    this.screenStream = null;
    this.socket.emit("voice:update", { sharing: false });
    this.emitChange();
  }

  /** Mede o volume para acender o indicador de quem está falando. */
  meter(id, stream) {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      this.audioContext ||= new AudioContext();
      const source = this.audioContext.createMediaStreamSource(stream);
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      this.meters.set(id, { analyser, data: new Uint8Array(analyser.fftSize), disconnect: () => source.disconnect() });
      if (!this.meterTimer) {
        this.meterTimer = setInterval(() => this.tickMeters(), 150);
      }
    } catch {
      // sem medidor, a chamada segue normal
    }
  }

  tickMeters() {
    let changed = false;
    this.meters.forEach((meter, id) => {
      meter.analyser.getByteTimeDomainData(meter.data);
      let peak = 0;
      for (const value of meter.data) peak = Math.max(peak, Math.abs(value - 128));
      const muted = id === "self" && (this.muted || (this.ptt && !this.talking));
      const talking = !muted && peak > 10;
      if (talking !== this.speaking.has(id)) {
        changed = true;
        if (talking) this.speaking.add(id);
        else this.speaking.delete(id);
      }
    });
    if (changed) this.emitChange();
  }

  close(notify = true) {
    if (this.closed) return;
    this.closed = true;
    if (notify) this.socket.emit("voice:leave");
    Object.entries(this.handlers).forEach(([event, handler]) => this.socket.off(event, handler));
    [...this.peers.keys()].forEach((id) => this.removePeer(id));
    this.localStream?.getTracks().forEach((track) => track.stop());
    this.screenStream?.getTracks().forEach((track) => track.stop());
    this.cameraStream?.getTracks().forEach((track) => track.stop());
    clearInterval(this.meterTimer);
    this.audioContext?.close?.();
  }
}
