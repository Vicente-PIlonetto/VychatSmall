import { useEffect, useState } from "react";

export const ACCENTS = [
  { id: "cobalt", label: "Azul", value: "#1f6fff" },
  { id: "cyan", label: "Ciano", value: "#00a3d9" },
  { id: "teal", label: "Verde-água", value: "#00a894" },
  { id: "lime", label: "Lima", value: "#7cb518" },
  { id: "amber", label: "Âmbar", value: "#f0a30a" },
  { id: "crimson", label: "Carmim", value: "#e51400" },
  { id: "magenta", label: "Magenta", value: "#d80073" },
  { id: "violet", label: "Violeta", value: "#7a3cff" },
  { id: "steel", label: "Aço", value: "#647687" }
];

export const THEMES = [
  { id: "glass", label: "Vidro" },
  { id: "oled", label: "Preto" },
  { id: "graphite", label: "Grafite" },
  { id: "light", label: "Claro" }
];

export const WALLPAPERS = [
  { id: "none", label: "Nenhum" },
  { id: "grid", label: "Grade" },
  { id: "dots", label: "Pontos" },
  { id: "lines", label: "Diagonais" },
  { id: "tiles", label: "Ladrilhos" },
  { id: "accent", label: "Cor de destaque" },
  { id: "steel", label: "Aço" },
  { id: "night", label: "Noite" },
  { id: "forest", label: "Mata" }
];
// "custom" usa a imagem enviada pela pessoa (prefs.wallpaperUrl).

export const BLUR_OPTIONS = [
  { id: "messages", label: "Mensagens", hint: "Texto das mensagens dentro da conversa." },
  { id: "previews", label: "Prévias na lista", hint: "Última mensagem mostrada na lista de conversas." },
  { id: "names", label: "Nomes e fotos", hint: "Nomes de contatos e grupos e as fotos de perfil." },
  { id: "media", label: "Fotos, vídeos, figurinhas e arquivos", hint: "Mídia, figurinhas e anexos dentro da conversa." }
];

const DEFAULTS = {
  theme: "glass",
  accent: "cobalt",
  enterToSend: true,
  quickReaction: "❤️",
  sendSound: true,
  notifySound: "vy",
  vibrate: true,
  fx: "light",
  pushToTalk: false,
  pttKey: "KeyV",
  shareQuality: "balanced",
  shareAudio: true,
  textSize: "normal",
  wallpaper: "none",
  wallpaperDim: 0,
  blur: { messages: false, previews: false, names: false, media: false },
  blurReveal: "hover",
  skinTone: 0,
  focusMode: false,
  sounds: true,
  wallpaperUrl: "",
  wallpaperBlur: 0
};
const KEY = "vychat_prefs";

function read() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "{}");
    // Uma vez: o antigo padrão "Preto" vira o novo padrão "Vidro".
    if (!stored.glassMigrated) {
      if (stored.theme === "oled") stored.theme = "glass";
      stored.glassMigrated = true;
    }
    // "glass" (liga/desliga) virou "fx" com três níveis.
    if (stored.glass === false && !stored.fx) stored.fx = "off";
    delete stored.glass;
    return { ...DEFAULTS, ...stored };
  } catch {
    return { ...DEFAULTS };
  }
}

export function applyPrefs(prefs) {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.glass = prefs.fx === "off" ? "off" : "on";
  root.dataset.fx = prefs.fx;
  root.dataset.text = prefs.textSize;
  root.dataset.wallpaper = prefs.wallpaper;
  root.style.setProperty("--wall-dim", String((prefs.wallpaperDim || 0) / 100));
  root.style.setProperty("--wall-image", prefs.wallpaperUrl ? `url("${prefs.wallpaperUrl.replace(/"/g, "")}")` : "none");
  root.style.setProperty("--wall-blur", `${prefs.wallpaperBlur || 0}px`);
  Object.entries({ ...DEFAULTS.blur, ...(prefs.blur || {}) }).forEach(([key, on]) => {
    root.dataset[`blur${key[0].toUpperCase()}${key.slice(1)}`] = on ? "on" : "off";
  });
  root.dataset.blurReveal = prefs.blurReveal;
  const accent = ACCENTS.find((item) => item.id === prefs.accent) || ACCENTS[0];
  root.style.setProperty("--accent", accent.value);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = prefs.theme === "light" ? "#f2f2f2" : prefs.theme === "graphite" ? "#1c1c1c" : prefs.theme === "glass" ? "#070812" : "#000000";
}

const listeners = new Set();
let current = read();

export function getPrefs() {
  return current;
}

export function setPrefs(patch) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyPrefs(current);
  listeners.forEach((listener) => listener(current));
}

export function usePrefs() {
  const [prefs, setState] = useState(current);
  useEffect(() => {
    listeners.add(setState);
    return () => listeners.delete(setState);
  }, []);
  return [prefs, setPrefs];
}
