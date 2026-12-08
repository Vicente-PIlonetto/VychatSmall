import { useSyncExternalStore } from "react";
import { api } from "./api.js";
import { createDraftStore } from "./drafts.js";

let token = null;

/** Rascunhos do app (um por aba), sincronizados pelo servidor. */
export const drafts = createDraftStore({
  save: (conversationId, text, clientId) => (token
    ? api(`/api/drafts/${conversationId}`, { token, method: "PUT", json: { text, clientId } }).catch(() => {})
    : undefined)
});

/** Ao entrar e ao reconectar: traz o que foi digitado nos outros aparelhos. */
export function syncDrafts(nextToken, { replace = false } = {}) {
  token = nextToken;
  if (!token) return Promise.resolve();
  return api("/api/drafts", { token }).then(({ drafts: list }) => {
    if (replace) list.forEach((draft) => drafts.applyRemote({ ...draft, clientId: "server" }));
    else drafts.load(list);
  }).catch(() => {});
}

// Não perde o fim da digitação ao fechar ou trocar de aba.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => drafts.flushAll());
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && drafts.flushAll());
}

/** Rascunho de uma conversa, atualizado quando muda (aqui ou em outro aparelho). */
export function useDraft(conversationId) {
  return useSyncExternalStore(
    (onChange) => drafts.subscribe((id) => id === conversationId && onChange()),
    () => drafts.get(conversationId)
  );
}
