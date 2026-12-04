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

export function initials(name = "?") {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";
}

const NAME_COLORS = ["#d14b7f", "#2f7d4f", "#7a4cd6", "#c26a12", "#1f78b4", "#b8453a", "#0f8a8a", "#8a6d00"];

export function nameColor(id = "") {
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
