/* Volume de cada pessoa na chamada (0 a 1), guardado neste aparelho. */
const KEY = "vychat_volumes";

function read() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

const clamp = (value) => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 1));

export function getVolume(id) {
  const value = read()[id];
  return value === undefined ? 1 : clamp(value);
}

export function setVolume(id, value) {
  const all = read();
  all[id] = clamp(value);
  localStorage.setItem(KEY, JSON.stringify(all));
  return all[id];
}
