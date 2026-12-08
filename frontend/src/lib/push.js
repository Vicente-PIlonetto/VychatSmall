import { api } from "./api.js";

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

export function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** 'on' | 'off' | 'denied' | 'unsupported' | 'install' (iPhone fora do app instalado) */
export async function pushStatus() {
  if (isIos() && !isStandalone()) return "install";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? "on" : "off";
}

async function subscribe(token) {
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const { publicKey } = await api("/api/push/key").catch(() => ({}));
    if (typeof publicKey !== "string" || !publicKey) {
      throw new Error("O servidor não respondeu a chave de notificação. Recarregue a página e tente de novo.");
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    });
  }
  await api("/api/push/subscribe", { token, method: "POST", json: { subscription: subscription.toJSON() } });
  return subscription;
}

export async function enablePush(token) {
  if (!pushSupported()) throw new Error("Este navegador não recebe notificações.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Permissão negada. Libere as notificações nas configurações do navegador.");
  try {
    await subscribe(token);
  } catch (error) {
    // Brave desliga o serviço de push do Google por padrão.
    if (/push service|AbortError|Registration failed/i.test(`${error.name} ${error.message}`)) {
      throw new Error(navigator.brave
        ? "O Brave bloqueia o serviço de push. Ative em brave://settings/privacy → “Usar os serviços do Google para mensagens push” e reinicie o navegador."
        : "O serviço de push do navegador não respondeu. Verifique se não está em aba anônima e tente de novo.");
    }
    throw error;
  }
}

/** Renova a inscrição em silêncio quando a permissão já foi dada. */
export async function syncPush(token) {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  try {
    await subscribe(token);
    return true;
  } catch {
    return false;
  }
}

export async function disablePush(token) {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  await api("/api/push/subscribe", { token, method: "DELETE", json: { endpoint: subscription.endpoint } }).catch(() => {});
  await subscription.unsubscribe();
}

export async function testNotification() {
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification("VyChat", {
    body: "As notificações estão funcionando.",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: "test"
  });
}

/** Notificação local (sem push), usada só quando a inscrição push não existe. */
export async function localNotification({ title, body, tag, conversationId, icon }) {
  if (!pushSupported() || Notification.permission !== "granted") return;
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(title, { body, tag, icon: icon || "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { conversationId }, renotify: true });
}
