/** Nome legível de uma tecla a partir de KeyboardEvent.code ("KeyV" → "V"). */
export function keyLabel(code) {
  if (!code) return "";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const names = { Space: "Espaço", Backquote: "`", CapsLock: "Caps Lock", ShiftLeft: "Shift esq.", ShiftRight: "Shift dir.", ControlLeft: "Ctrl esq.", ControlRight: "Ctrl dir.", AltLeft: "Alt", AltRight: "AltGr", Tab: "Tab" };
  return names[code] || code.replace(/^(Numpad|Arrow)/, "$1 ");
}
