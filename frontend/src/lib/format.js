const DAY = 24 * 60 * 60 * 1000;

function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function daysAgo(iso) {
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);
}

export function formatTime(iso) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Data curta para a lista de conversas: 14:32 · Ontem · terça-feira · 12/03/2026 */
export function listDate(iso) {
  if (!iso) return "";
  const diff = daysAgo(iso);
  if (diff === 0) return formatTime(iso);
  if (diff === 1) return "Ontem";
  if (diff < 7) return new Date(iso).toLocaleDateString("pt-BR", { weekday: "long" });
  return new Date(iso).toLocaleDateString("pt-BR");
}

/** Separador de dias dentro da conversa. */
export function dayLabel(iso) {
  const diff = daysAgo(iso);
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Ontem";
  if (diff < 7) {
    const name = new Date(iso).toLocaleDateString("pt-BR", { weekday: "long" });
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

export function sameDay(a, b) {
  return startOfDay(new Date(a)).getTime() === startOfDay(new Date(b)).getTime();
}

export function lastSeenLabel(iso) {
  if (!iso) return "";
  const diff = daysAgo(iso);
  if (diff === 0) return `visto por último hoje às ${formatTime(iso)}`;
  if (diff === 1) return `visto por último ontem às ${formatTime(iso)}`;
  return `visto por último em ${new Date(iso).toLocaleDateString("pt-BR")} às ${formatTime(iso)}`;
}

export function formatDuration(totalSeconds = 0) {
  const safe = Number.isFinite(totalSeconds) ? totalSeconds : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function fileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2).replace(".", ",")} GB`;
}

const graphemes = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("pt-BR", { granularity: "grapheme" }) : null;

/** Primeiro caractere visível (um emoji inteiro conta como um só). */
function firstGrapheme(text) {
  if (graphemes) return graphemes.segment(text)[Symbol.iterator]().next().value?.segment || "";
  return Array.from(text)[0] || "";
}

export function initials(name = "?") {
  return String(name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => firstGrapheme(part).toUpperCase())
    .join("") || "?";
}

// Sem vermelho nem laranja: no app, vermelho significa erro/alerta.
export const NAME_COLORS = ["#c2457e", "#2f8a52", "#7a4cd6", "#1f78b4", "#0f8a8a", "#8a6d00", "#4a5bd4", "#9c3fb0"];

// Cores escolhidas no perfil (id -> #hex); valem para avatar, nome, barrinha e luz.
let customColors = new Map();
export function setCustomColors(users = []) {
  customColors = new Map(users.filter((user) => user.color).map((user) => [user.id, user.color]));
}

export function nameColor(id = "") {
  const custom = customColors.get(id);
  if (custom) return custom;
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return NAME_COLORS[Math.abs(hash) % NAME_COLORS.length];
}

export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETE_FOR_ALL_WINDOW_MS = 48 * 60 * 60 * 1000;

export function attachmentLabel(kind, fileName) {
  if (kind === "image") return "Foto";
  if (kind === "video") return "Vídeo";
  if (kind === "audio") return "Mensagem de voz";
  if (kind === "file") return fileName || "Documento";
  return "";
}
