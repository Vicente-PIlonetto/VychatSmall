export const STATUS_META = {
  available: { label: "Disponível", tone: "ok" },
  away: { label: "Ausente", tone: "warn" },
  busy: { label: "Ocupado", tone: "danger" },
  dnd: { label: "Não perturbe", tone: "dnd" },
  call: { label: "Em chamada", tone: "call" }
};

export function statusLine(user, online) {
  if (!user) return "";
  const meta = STATUS_META[user.status] || STATUS_META.available;
  if (!online) return user.statusText || "";
  if (user.status === "available" || !user.status) return user.statusText ? `online · ${user.statusText}` : "online";
  return [meta.label, user.statusText].filter(Boolean).join(" · ");
}
