/* Avisa quando o servidor publicou uma versão nova do app. */
let loaded = null;

export async function checkVersion() {
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    const { version } = await res.json();
    if (!loaded) {
      loaded = version;
      return false;
    }
    return version !== loaded;
  } catch {
    return false;
  }
}
