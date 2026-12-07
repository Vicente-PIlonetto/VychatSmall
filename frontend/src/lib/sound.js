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

let last = 0;
/** kind: "message" (outra conversa / sem foco) | "active" (conversa aberta) | "mention" | "task" | "sent" */
export function playSound(kind = "message") {
  if (!getPrefs().sounds) return;
  const now = Date.now();
  if (kind !== "sent" && now - last < 700) return; // evita rajadas quando chegam várias mensagens juntas
  if (kind !== "sent") last = now;
  const audio = ctx();
  if (!audio || audio.state !== "running") return;
  if (kind === "sent") {
    // "blip" curto subindo: a mensagem saiu.
    glide(audio, { from: 520, to: 860, start: 0, duration: 0.09, gain: 0.045 });
  } else if (kind === "active") {
    glide(audio, { from: 900, to: 680, start: 0, duration: 0.1, gain: 0.05 });
  } else if (kind === "mention") {
    glide(audio, { from: 660, to: 990, start: 0, duration: 0.12, gain: 0.1, type: "triangle" });
    glide(audio, { from: 990, to: 1320, start: 0.1, duration: 0.14, gain: 0.09, type: "triangle" });
    glide(audio, { from: 1320, to: 1480, start: 0.2, duration: 0.22, gain: 0.07 });
  } else if (kind === "task") {
    tone(audio, { freq: 660, start: 0, duration: 0.12, gain: 0.1, type: "triangle" });
    tone(audio, { freq: 990, start: 0.1, duration: 0.18, gain: 0.1, type: "triangle" });
  } else {
    // "vy": desce e sobe, com uma quinta por cima.
    glide(audio, { from: 880, to: 660, start: 0, duration: 0.12, gain: 0.11 });
    glide(audio, { from: 740, to: 1110, start: 0.1, duration: 0.24, gain: 0.1 });
    tone(audio, { freq: 1660, start: 0.16, duration: 0.2, gain: 0.025 });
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
