import { api } from "./api.js";

const PACK = ["bom-dia", "kkkkk", "valeu", "partiu", "top", "feito", "cafe", "reuniao", "to-indo", "boa-noite", "sextou", "ok"];
export const BUILTIN_STICKERS = PACK.map((id) => `/stickers-pack/${id}.png`);

/** Converte qualquer imagem em figurinha 512×512 (mantém transparência). */
export async function imageToSticker(blob) {
  const bitmap = await createImageBitmap(blob);
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const scale = Math.min(size / bitmap.width, size / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  const webp = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
  if (webp && webp.type === "image/webp") return webp;
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export async function createSticker(token, blob) {
  const sticker = await imageToSticker(blob);
  const body = new FormData();
  body.append("sticker", sticker, sticker.type === "image/webp" ? "figurinha.webp" : "figurinha.png");
  return (await api("/api/stickers", { token, method: "POST", body })).sticker;
}

export async function saveSticker(token, url) {
  return (await api("/api/stickers/save", { token, method: "POST", json: { url } })).sticker;
}
