/** Quando começa o "Bora jogar?", em linguagem de conversa. */
export function whenLabel(startsAt, now = Date.now()) {
  const start = new Date(startsAt);
  const diffMin = Math.round((start.getTime() - now) / 60000);
  if (diffMin < -1) return "começou";
  if (diffMin <= 1) return "agora";
  if (diffMin < 60) return `em ${diffMin} min`;
  const time = start.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date(now);
  const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5);
  if (days === 0) return `hoje às ${time}`;
  if (days === 1) return `amanhã às ${time}`;
  const weekday = start.toLocaleDateString("pt-BR", { weekday: "short" });
  const date = start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `${weekday}, ${date} às ${time}`;
}
