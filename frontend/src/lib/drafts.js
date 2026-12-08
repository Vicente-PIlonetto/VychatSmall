// Rascunhos sincronizados entre aparelhos: guarda local na hora, manda ao
// servidor com um pequeno atraso e aplica o que chega dos outros aparelhos.

export function createDraftStore({ save, delay = 700, clientId = Math.random().toString(36).slice(2) } = {}) {
  const drafts = new Map();
  const timers = new Map();
  const listeners = new Set();
  const notify = (conversationId, text, remote) => listeners.forEach((listener) => listener(conversationId, text, remote));

  function flush(conversationId) {
    clearTimeout(timers.get(conversationId));
    timers.delete(conversationId);
    return save?.(conversationId, drafts.get(conversationId) || "", clientId);
  }

  return {
    clientId,
    get: (conversationId) => drafts.get(conversationId) || "",
    all: () => new Map(drafts),
    /** O que veio do servidor ao entrar (não sobrescreve o que já foi digitado aqui). */
    load(list = []) {
      for (const { conversationId, text } of list) {
        if (!drafts.has(conversationId)) {
          drafts.set(conversationId, text);
          notify(conversationId, text, true);
        }
      }
    },
    set(conversationId, text) {
      if ((drafts.get(conversationId) || "") === text) return;
      if (text) drafts.set(conversationId, text);
      else drafts.delete(conversationId);
      notify(conversationId, text, false);
      clearTimeout(timers.get(conversationId));
      timers.set(conversationId, setTimeout(() => flush(conversationId), delay));
    },
    /** Enviou a mensagem: apaga já, sem esperar. */
    clear(conversationId) {
      drafts.delete(conversationId);
      notify(conversationId, "", false);
      return flush(conversationId);
    },
    /** Mudança vinda de outro aparelho. Ignora o eco do próprio. */
    applyRemote({ conversationId, text, clientId: from }) {
      if (from === clientId) return false;
      if (timers.has(conversationId)) return false; // há digitação local ainda não enviada: ela vence
      if (text) drafts.set(conversationId, text);
      else drafts.delete(conversationId);
      notify(conversationId, text || "", true);
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    flushAll() {
      return Promise.all([...timers.keys()].map(flush));
    }
  };
}
