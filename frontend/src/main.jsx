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

const path = window.location.pathname;
const invite = path.match(/^\/convite\/([\w-]+)/);
createRoot(document.getElementById("root")).render(
  invite ? <InviteSignup token={invite[1]} /> : path.startsWith("/admin") ? <AdminApp /> : <ChatApp />
);
