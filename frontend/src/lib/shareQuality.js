/* Perfis de qualidade da transmissão de tela. */

export const SHARE_PRESETS = [
  { id: "text", label: "Texto nítido", hint: "1080p · 15 fps — código, documentos", height: 1080, fps: 15, bitrate: 2_500_000, hint2: "detail" },
  { id: "balanced", label: "Equilibrado", hint: "720p · 30 fps — o padrão", height: 720, fps: 30, bitrate: 2_000_000, hint2: "motion" },
  { id: "smooth", label: "Jogo / vídeo", hint: "720p · 60 fps — movimento fluido", height: 720, fps: 60, bitrate: 4_000_000, hint2: "motion" },
  { id: "max", label: "Máxima", hint: "1080p · 60 fps — precisa de internet boa", height: 1080, fps: 60, bitrate: 6_000_000, hint2: "motion" },
  { id: "saver", label: "Economia (4G)", hint: "480p · 15 fps — internet fraca", height: 480, fps: 15, bitrate: 800_000, hint2: "detail" }
];

const MIN_BITRATE = 500_000;

export function presetById(id) {
  return SHARE_PRESETS.find((preset) => preset.id === id) || SHARE_PRESETS[1];
}

export function contentHintFor(id) {
  return presetById(id).hint2;
}

export function displayConstraints(id, audio) {
  const preset = presetById(id);
  return {
    video: { height: { ideal: preset.height, max: preset.height }, frameRate: { ideal: preset.fps, max: preset.fps } },
    audio: Boolean(audio)
  };
}

/**
 * Parâmetros do envio para cada pessoa. A chamada é em malha (cada um recebe uma cópia),
 * então com mais de 2 pessoas assistindo a taxa cai para caber no upload de quem transmite.
 */
export function senderEncoding(id, viewers) {
  const preset = presetById(id);
  const share = viewers <= 2 ? 1 : 2 / viewers;
  return { maxBitrate: Math.max(MIN_BITRATE, Math.round(preset.bitrate * share)), maxFramerate: preset.fps };
}
