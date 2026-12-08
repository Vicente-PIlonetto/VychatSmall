import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/onest";
import "./styles.css";
import "./glass.css";
import { applyPrefs, getPrefs, setPrefs } from "./lib/prefs.js";
import ChatApp from "./chat/ChatApp.jsx";
import AdminApp from "./admin/AdminApp.jsx";
import InviteSignup from "./chat/InviteSignup.jsx";

if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").then((registration) => registration.update()).catch(() => {});
  });
}

applyPrefs(getPrefs());

// Desfoque: estado de foco da janela e atalho Ctrl+Shift+B.
const setFocus = () => { document.documentElement.dataset.windowFocus = document.hasFocus() ? "on" : "off"; };
window.addEventListener("focus", setFocus);
window.addEventListener("blur", setFocus);
setFocus();
window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "b") {
    event.preventDefault();
    const prefs = getPrefs();
    const all = Object.values(prefs.blur || {}).every(Boolean);
    setPrefs({ blur: { messages: !all, previews: !all, names: !all, media: !all } });
  }
});

// Efeito máximo: uma luz atrás do vidro segue o mouse (só transform, sem recalcular estilo).
const cursorLight = document.querySelector(".cursor-light");
if (cursorLight && window.matchMedia("(pointer: fine)").matches) {
  let frame = 0;
  let x = 0;
  let y = 0;
  window.addEventListener("pointermove", (event) => {
    x = event.clientX;
    y = event.clientY;
    if (frame || document.documentElement.dataset.fx !== "max") return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      cursorLight.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      cursorLight.classList.add("on");
    });
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => cursorLight.classList.remove("on"));
}

const path = window.location.pathname;
const invite = path.match(/^\/convite\/([\w-]+)/);
createRoot(document.getElementById("root")).render(
  invite ? <InviteSignup token={invite[1]} /> : path.startsWith("/admin") ? <AdminApp /> : <ChatApp />
);
