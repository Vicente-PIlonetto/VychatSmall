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

let last = 0;
/** kind: "message" (outra conversa / janela sem foco) | "active" (conversa aberta) | "task" */
export function playSound(kind = "message") {
  if (!getPrefs().sounds) return;
  const now = Date.now();
  if (now - last < 700) return; // evita rajadas quando chegam várias mensagens juntas
  last = now;
  const audio = ctx();
  if (!audio || audio.state !== "running") return;
  if (kind === "active") {
    tone(audio, { freq: 880, start: 0, duration: 0.09, gain: 0.05 });
  } else if (kind === "task") {
    tone(audio, { freq: 660, start: 0, duration: 0.12, gain: 0.1, type: "triangle" });
    tone(audio, { freq: 990, start: 0.1, duration: 0.18, gain: 0.1, type: "triangle" });
  } else {
    tone(audio, { freq: 740, start: 0, duration: 0.13, gain: 0.12 });
    tone(audio, { freq: 1110, start: 0.11, duration: 0.22, gain: 0.1 });
  }
}
