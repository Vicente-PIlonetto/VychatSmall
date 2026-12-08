import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

/* Imagens das prévias de link: uploads/previews/<messageId>.<ext>. */

export function previewDir() {
  return path.join(config.uploadDir, "previews");
}

export function previewImagePath(messageId) {
  const dir = previewDir();
  if (!fs.existsSync(dir)) return null;
  const name = fs.readdirSync(dir).find((file) => file.replace(/\.[^.]+$/, "") === messageId);
  return name ? path.join(dir, name) : null;
}

/** Remove uploads/previews/<id>.* das mensagens indicadas. */
export function removePreviewImages(ids) {
  const dir = previewDir();
  if (!fs.existsSync(dir)) return;
  const wanted = new Set(ids);
  fs.readdirSync(dir).forEach((name) => {
    if (wanted.has(name.replace(/\.[^.]+$/, ""))) fs.rmSync(path.join(dir, name), { force: true });
  });
}
