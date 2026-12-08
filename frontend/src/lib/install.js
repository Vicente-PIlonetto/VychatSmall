import { useEffect, useState } from "react";
import { isIos, isStandalone } from "./push.js";

/* Instalação do PWA: guarda o evento do Chrome/Android para usar num botão. */
let deferred = null;
const listeners = new Set();

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferred = event;
  listeners.forEach((listener) => listener());
});
window.addEventListener("appinstalled", () => {
  deferred = null;
  localStorage.setItem("vychat_installed", "1");
  listeners.forEach((listener) => listener());
});

export function installState() {
  if (isStandalone() || localStorage.getItem("vychat_installed")) return "installed";
  if (deferred) return "prompt";
  if (isIos()) return "ios";
  return "manual";
}

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  listeners.forEach((listener) => listener());
  return outcome === "accepted";
}

export function useInstall() {
  const [state, setState] = useState(installState);
  useEffect(() => {
    const update = () => setState(installState());
    listeners.add(update);
    return () => listeners.delete(update);
  }, []);
  return state;
}
