/* Volume de cada pessoa na chamada (0 a 2 = até 200%), guardado neste aparelho. */
export const MAX_VOLUME = 2;
const KEY = "vychat_volumes";

function read() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

const clamp = (value) => Math.min(MAX_VOLUME, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 1));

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

/**
 * Como tocar uma pessoa: até 100% basta o volume do elemento de áudio; acima disso
 * o som passa por um GainNode (o elemento fica mudo, só para o Chrome puxar o áudio).
 * Depois que o ganho existe, segue por ele para não alternar entre os dois caminhos.
 */
export function volumePlan(volume, deafened, hasGain) {
  if (volume > 1 || hasGain) return { elementVolume: 1, elementMuted: true, gain: deafened ? 0 : volume };
  return { elementVolume: volume, elementMuted: deafened, gain: null };
}
