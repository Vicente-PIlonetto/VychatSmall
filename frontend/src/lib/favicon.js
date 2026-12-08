/* Ícone da aba com contador de conversas não lidas. */
let link = null;
let base = null;
let lastCount = -1;

function ensureLink() {
  if (link) return link;
  link = document.querySelector('link[rel="icon"]') || document.createElement("link");
  link.rel = "icon";
  link.type = "image/png";
  document.head.appendChild(link);
  return link;
}

function loadBase() {
  if (base) return Promise.resolve(base);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      base = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = "/icons/icon-192.png";
  });
}

export async function setFaviconBadge(count) {
  if (count === lastCount) return;
  lastCount = count;
  const icon = await loadBase();
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (icon) {
    g.save();
    g.beginPath();
    g.roundRect?.(0, 0, size, size, 16);
    g.clip();
    g.drawImage(icon, 0, 0, size, size);
    g.restore();
  }
  if (count > 0) {
    const label = count > 99 ? "99+" : String(count);
    const r = label.length > 1 ? 21 : 19;
    g.beginPath();
    g.arc(size - r + 2, r - 2, r, 0, Math.PI * 2);
    g.fillStyle = "#ff3b30";
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = "#000";
    g.stroke();
    g.fillStyle = "#fff";
    g.font = `700 ${label.length > 2 ? 18 : label.length > 1 ? 24 : 28}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, size - r + 2, r);
  }
  ensureLink().href = canvas.toDataURL("image/png");
}
