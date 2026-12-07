/* Recibo no estilo "Visto": uma linha só, embaixo da minha última mensagem. */

const firstName = (name = "") => name.split(" ")[0] || name;

function ago(iso, now) {
  const min = Math.floor((now - Date.parse(iso)) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "ontem" : `há ${days} dias`;
}

function joinNames(names) {
  if (names.length <= 1) return names[0] || "";
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} e mais ${names.length - 2}`;
}

/** { messageId, text, seenBy } para a última mensagem (se for minha), ou null. */
export function seenLine(messages, conversation, meId, now = Date.now()) {
  const last = [...messages].reverse().find((item) => item.kind !== "system" && !item.pending && !item.failed && !item.deletedAt);
  if (!last || last.senderId !== meId) return null;
  const others = conversation.members.filter((member) => member.id !== meId && (!member.joinedAt || member.joinedAt <= last.createdAt));
  if (others.length === 0) return { messageId: last.id, text: "Enviada", seenBy: [] };
  const seen = others.filter((member) => (member.lastReadAt || "") >= last.createdAt);
  const seenBy = seen.map((member) => member.id);
  if (conversation.type !== "group") {
    if (seen.length) return { messageId: last.id, text: `Visto ${ago(seen[0].lastReadAt, now)}`, seenBy };
  } else if (seen.length === others.length) {
    return { messageId: last.id, text: "Visto por todos", seenBy };
  } else if (seen.length) {
    return { messageId: last.id, text: `Visto por ${joinNames(seen.map((member) => firstName(member.displayName)))}`, seenBy };
  }
  const delivered = others.every((member) => (member.lastDeliveredAt || "") >= last.createdAt);
  return { messageId: last.id, text: delivered ? "Entregue" : "Enviada", seenBy: [] };
}
