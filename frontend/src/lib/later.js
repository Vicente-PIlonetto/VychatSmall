// "Pra depois": atalhos de horário e como mostrar a hora do lembrete.

const HOUR = 3600e3;

function at(base, days, hours, minutes = 0) {
  const date = new Date(base);
  date.setDate(date.getDate() + days);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

/** Atalhos que fazem sentido agora (sem "hoje à noite" se já é noite). */
export function laterPresets(now = new Date()) {
  const presets = [
    { id: "1h", label: "Em 1 hora", at: new Date(now.getTime() + HOUR) },
    { id: "3h", label: "Em 3 horas", at: new Date(now.getTime() + 3 * HOUR) }
  ];
  if (now.getHours() < 18) presets.push({ id: "tonight", label: "Hoje à noite", at: at(now, 0, 20) });
  presets.push({ id: "tomorrow", label: "Amanhã cedo", at: at(now, 1, 9) });
  const day = now.getDay(); // 0 = domingo
  if (day >= 1 && day <= 4) {
    presets.push({ id: "weekend", label: "No fim de semana", at: at(now, 6 - day, 10) });
  } else if (day !== 0) {
    // Domingo não: "amanhã cedo" já é segunda cedo.
    presets.push({ id: "monday", label: "Segunda cedo", at: at(now, ((8 - day) % 7) || 7, 9) });
  }
  return presets;
}

const pad = (value) => String(value).padStart(2, "0");
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "hoje às 20:00", "amanhã às 09:00", "sáb às 10:00" (até 6 dias) ou "15/12 às 09:00". */
export function laterLabel(iso, now = new Date()) {
  const date = new Date(iso);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOf = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOf(date) - startOf(now)) / (24 * HOUR));
  if (days === 0) return `hoje às ${time}`;
  if (days === 1) return `amanhã às ${time}`;
  if (days === -1) return `ontem às ${time}`;
  if (days > 1 && days < 7) return `${WEEKDAYS[date.getDay()]} às ${time}`;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} às ${time}`;
}

/** Valor para <input type="datetime-local"> no fuso do aparelho. */
export function toLocalInput(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
