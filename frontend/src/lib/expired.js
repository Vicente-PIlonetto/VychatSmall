/**
 * Mensagens temporárias que venceram: some com elas da lista e troca as citações
 * que apontavam para elas por "indisponível", para o texto não continuar na tela.
 */
export function applyExpired(messages, ids) {
  const gone = new Set(ids);
  return messages
    .filter((message) => !gone.has(message.id))
    .map((message) => (message.replyTo && gone.has(message.replyTo.id) ? { ...message, replyTo: { id: null, missing: true } } : message));
}

/** Ids das mensagens cujo prazo já passou pelo relógio deste aparelho. */
export function expiredIds(messages, now = Date.now()) {
  return messages.filter((message) => message.expiresAt && Date.parse(message.expiresAt) <= now).map((message) => message.id);
}
