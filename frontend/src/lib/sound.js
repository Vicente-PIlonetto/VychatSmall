import { getPrefs } from "./prefs.js";

/* Sons curtos gerados na hora (sem arquivos de áudio). */
let context = null;

function ctx() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  if (!context) context = new AudioContext();
  if (context.state === "suspended") context.resume().catch(() => {});
  return context;
}

// Navegadores só liberam áudio depois de um gesto do usuário.
["pointerdown", "keydown"].forEach((event) => window.addEventListener(event, () => ctx(), { once: true, capture: true }));

function tone(audio, { freq, start, duration, gain, type = "sine" }) {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audio.currentTime + start);
  amp.gain.setValueAtTime(0.0001, audio.currentTime + start);
  amp.gain.exponentialRampToValueAtTime(gain, audio.currentTime + start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + start + duration);
  osc.connect(amp).connect(audio.destination);
  osc.start(audio.currentTime + start);
  osc.stop(audio.currentTime + start + duration + 0.02);
}

// Glissando: a "assinatura" do VyChat é um tom que desliza.
function glide(audio, { from, to, start, duration, gain, type = "sine" }) {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  const t0 = audio.currentTime + start;
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + duration * 0.6);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(amp).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

/* ── Saída com eco curto e compressor: deixa os toques "redondos" e sem estalo ── */
let bus = null;
function output(audio) {
  if (bus && bus.audio === audio) return bus.input;
  const input = audio.createGain();
  const comp = audio.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  const delay = audio.createDelay(1);
  delay.delayTime.value = 0.13;
  const feedback = audio.createGain();
  feedback.gain.value = 0.22;
  const damp = audio.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = 2600;
  const wet = audio.createGain();
  wet.gain.value = 0.28;
  input.connect(comp);
  input.connect(delay);
  delay.connect(damp).connect(feedback).connect(delay);
  damp.connect(wet).connect(comp);
  comp.connect(audio.destination);
  bus = { audio, input };
  return input;
}

// Sino: fundamental + harmônicos que somem mais rápido (soa como metal/marimba, não como bip).
const PARTIALS = [[1, 1, 1], [2.0, 0.32, 0.55], [3.01, 0.12, 0.35], [4.17, 0.05, 0.22]];
function bell(audio, { freq, start, gain, decay = 0.6 }) {
  const out = output(audio);
  const t0 = audio.currentTime + start;
  PARTIALS.forEach(([ratio, level, life]) => {
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.frequency.setValueAtTime(freq * ratio, t0);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain * level, t0 + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + decay * life);
    osc.connect(amp).connect(out);
    osc.start(t0);
    osc.stop(t0 + decay * life + 0.05);
  });
}

// Gota: um tom que sobe rápido e some, com ressonância.
function drop(audio, { from, to, start, gain }) {
  const out = output(audio);
  const t0 = audio.currentTime + start;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + 0.07);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
  osc.connect(amp).connect(out);
  osc.start(t0);
  osc.stop(t0 + 0.26);
}

export const NOTIFY_SOUNDS = [
  ["vy", "Vy"],
  ["drop", "Gota"],
  ["classic", "Clássico"],
  ["custom", "Personalizado"]
];

/* ── Som próprio enviado pela pessoa ── */
let custom = { key: null, buffer: null, loading: null };

/** Baixa e decodifica o som próprio (fica em memória). key muda quando o som é trocado. */
export function loadCustomSound(token, key) {
  if (!key) {
    custom = { key: null, buffer: null, loading: null };
    return Promise.resolve(null);
  }
  if (custom.key === key && (custom.buffer || custom.loading)) return custom.loading || Promise.resolve(custom.buffer);
  const audio = ctx();
  const loading = fetch(`/api/me/notify-sound/file?v=${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } })
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("sem som"))))
    .then((data) => new Promise((resolve, reject) => (audio || new (window.AudioContext || window.webkitAudioContext)()).decodeAudioData(data, resolve, reject)))
    .then((buffer) => {
      if (custom.key === key) custom = { key, buffer, loading: null };
      return buffer;
    })
    .catch(() => {
      if (custom.key === key) custom = { key, buffer: null, loading: null };
      return null;
    });
  custom = { key, buffer: null, loading };
  return loading;
}

export const CUSTOM_MAX_SECONDS = 4;

function playBuffer(audio, buffer) {
  const source = audio.createBufferSource();
  const amp = audio.createGain();
  source.buffer = buffer;
  const length = Math.min(buffer.duration, CUSTOM_MAX_SECONDS);
  amp.gain.setValueAtTime(0.9, audio.currentTime);
  if (buffer.duration > CUSTOM_MAX_SECONDS) {
    amp.gain.setValueAtTime(0.9, audio.currentTime + length - 0.4);
    amp.gain.linearRampToValueAtTime(0.0001, audio.currentTime + length);
  }
  source.connect(amp).connect(audio.destination);
  source.start();
  source.stop(audio.currentTime + length + 0.05);
}

function notify(audio, kind, style) {
  if (style === "custom" && custom.buffer && (kind === "message" || kind === "mention")) {
    playBuffer(audio, custom.buffer);
    return;
  }
  if (style === "classic") {
    if (kind === "mention") {
      glide(audio, { from: 660, to: 990, start: 0, duration: 0.12, gain: 0.1, type: "triangle" });
      glide(audio, { from: 990, to: 1320, start: 0.1, duration: 0.14, gain: 0.09, type: "triangle" });
      glide(audio, { from: 1320, to: 1480, start: 0.2, duration: 0.22, gain: 0.07 });
    } else {
      glide(audio, { from: 880, to: 660, start: 0, duration: 0.12, gain: 0.11 });
      glide(audio, { from: 740, to: 1110, start: 0.1, duration: 0.24, gain: 0.1 });
      tone(audio, { freq: 1660, start: 0.16, duration: 0.2, gain: 0.025 });
    }
    return;
  }
  if (style === "drop") {
    drop(audio, { from: 900, to: 1900, start: 0, gain: 0.22 });
    drop(audio, { from: 1300, to: 2600, start: 0.11, gain: 0.14 });
    if (kind === "mention") drop(audio, { from: 1700, to: 3200, start: 0.22, gain: 0.12 });
    return;
  }
  // "Vy": duas notas de sino subindo uma quinta (G5 → D6); marcação ganha a terceira.
  bell(audio, { freq: 784, start: 0, gain: 0.2, decay: 0.55 });
  bell(audio, { freq: 1175, start: 0.085, gain: 0.17, decay: 0.9 });
  if (kind === "mention") bell(audio, { freq: 1568, start: 0.17, gain: 0.13, decay: 1 });
}

let last = 0;
/** kind: "message" (outra conversa / sem foco) | "active" (conversa aberta) | "mention" | "task" | "sent". style força um estilo (prévia). */
export function playSound(kind = "message", style) {
  const prefs = getPrefs();
  if (!prefs.sounds && !style) return;
  const now = Date.now();
  if (!style && kind !== "sent" && now - last < 700) return; // evita rajadas quando chegam várias mensagens juntas
  if (!style && kind !== "sent") last = now;
  const audio = ctx();
  if (!audio || audio.state !== "running") return;
  if (kind === "sent") {
    // "blip" curto subindo: a mensagem saiu.
    glide(audio, { from: 520, to: 860, start: 0, duration: 0.09, gain: 0.045 });
  } else if (kind === "active") {
    bell(audio, { freq: 1175, start: 0, gain: 0.07, decay: 0.35 });
  } else if (kind === "task") {
    bell(audio, { freq: 660, start: 0, gain: 0.16, decay: 0.5 });
    bell(audio, { freq: 990, start: 0.1, gain: 0.15, decay: 0.7 });
  } else {
    notify(audio, kind, style || prefs.notifySound || "vy");
  }
}

/** Vibração curta (só celular; respeita a preferência de sons). */
export function buzz(pattern = 15) {
  if (getPrefs().vibrate === false) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* sem suporte */
  }
}
