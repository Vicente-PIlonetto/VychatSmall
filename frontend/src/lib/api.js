import { useState } from "react";

export async function api(path, { token, method = "GET", body, json, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(json);
  }
  const res = await fetch(path, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) window.dispatchEvent(new CustomEvent("session-expired"));
  if (!res.ok) throw new Error(data.error || "Não foi possível concluir. Tente de novo.");
  return data;
}

/** Upload com progresso (fetch não expõe progresso de envio). */
export function uploadWithProgress(path, { token, body, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // resposta sem JSON
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || "Falha no envio."));
    };
    xhr.onerror = () => reject(new Error("Sem conexão com o servidor."));
    xhr.send(body);
  });
}

export function fileUrl(file, token, download = false) {
  return `${file.url}?token=${encodeURIComponent(token)}${download ? "&download=1" : ""}`;
}

export function useStoredSession(key) {
  const [session, setSessionState] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  });
  const setSession = (next) => {
    setSessionState(next);
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
  };
  return [session, setSession];
}
