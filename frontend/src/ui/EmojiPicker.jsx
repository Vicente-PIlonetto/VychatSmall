import React, { useEffect, useMemo, useRef, useState } from "react";
import { Car, Clock3, Flag, Heart, Lamp, PawPrint, Pizza, Search, Smile, Trophy, Users } from "lucide-react";
import { getPrefs, setPrefs } from "../lib/prefs.js";
import StickerTab from "./StickerTab.jsx";

/* Painel no estilo do Win + . : emojis, kaomoji e símbolos. */

const GROUPS = [
  { id: 0, label: "Carinhas", icon: Smile },
  { id: 1, label: "Pessoas", icon: Users },
  { id: 3, label: "Animais e natureza", icon: PawPrint },
  { id: 4, label: "Comida", icon: Pizza },
  { id: 5, label: "Viagem e lugares", icon: Car },
  { id: 6, label: "Atividades", icon: Trophy },
  { id: 7, label: "Objetos", icon: Lamp },
  { id: 8, label: "Símbolos", icon: Heart },
  { id: 9, label: "Bandeiras", icon: Flag }
];

export const KAOMOJI = [
  ["Felizes", ["(＾▽＾)", "(◕‿◕)", "(✿◠‿◠)", "ヽ(・∀・)ﾉ", "(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧", "(*^‿^*)", "(≧◡≦)", "＼(^o^)／", "(｡♥‿♥｡)", "(￣▽￣)ノ", "٩(◕‿◕)۶", "(•̀ᴗ•́)و ̑̑"]],
  ["Saudações", ["(・ω・)ノ", "ヾ(・ω・*)", "(＾◇＾)ﾉ", "(*・ω・)ﾉ", "( ´ ▽ ` )ﾉ", "(￣▽￣)/"]],
  ["Carinho", ["(っ˘з(˘⌣˘ )", "(づ｡◕‿‿◕｡)づ", "(♡°▽°♡)", "(´｡• ω •｡`) ♡", "(˘︶˘).｡.:*♡", "⊂(・▽・⊂)"]],
  ["Tristes", ["(╥﹏╥)", "(ಥ﹏ಥ)", "(T_T)", "(｡•́︿•̀｡)", "(´；ω；`)", "( ˘︹˘ )"]],
  ["Bravos", ["(╯°□°）╯︵ ┻━┻", "┬─┬ノ( º _ ºノ)", "(ಠ_ಠ)", "(¬_¬)", "ヽ(`Д´)ﾉ", "(눈_눈)", "(ノಠ益ಠ)ノ彡┻━┻"]],
  ["Surpresos", ["(°o°)", "(⊙_⊙)", "Σ(°△°|||)", "(O_O;)", "(゜゜)", "(ʘ‿ʘ)"]],
  ["Sei lá", ["¯\\_(ツ)_/¯", "┐(︶▽︶)┌", "╮(╯_╰)╭", "ʅ(°_°)ʃ", "(ー_ー)", "( ͡° ͜ʖ ͡°)"]],
  ["Animais", ["(=^･ω･^=)", "ʕ•ᴥ•ʔ", "(・θ・)", "U・ᴥ・U", "(V)(°,,,,°)(V)", "><(((('>"]]
];

export const SYMBOLS = [
  ["Pontuação", "… – — « » “ ” ‘ ’ ¡ ¿ · • ‣ ※ ‼ ⁇ § ¶ † ‡ ° ′ ″".split(" ")],
  ["Moedas", "R$ $ € £ ¥ ¢ ₿ ₹ ₩ ₽ ₺ ₱".split(" ")],
  ["Setas", "← → ↑ ↓ ↔ ↕ ⇐ ⇒ ⇑ ⇓ ⇔ ↩ ↪ ⤴ ⤵ ➜ ➤ ↗ ↘ ↙ ↖".split(" ")],
  ["Matemática", "± × ÷ = ≠ ≈ ≤ ≥ < > ∞ √ ∑ ∏ ∆ π µ ‰ % ½ ⅓ ¼ ¾ ² ³ ¹".split(" ")],
  ["Formas", "★ ☆ ✦ ✧ ● ○ ◉ ◎ ■ □ ▪ ▫ ▲ △ ▼ ▽ ◆ ◇ ♥ ♡ ♦ ♣ ♠ ✓ ✔ ✗ ✘ ☐ ☑ ☒".split(" ")],
  ["Outros", "© ® ™ ℃ ℉ № ♪ ♫ ☀ ☁ ☂ ☎ ✉ ✂ ✎ ⌘ ⌥ ⏎ ⌫".split(" ")]
];

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🎉", "🔥"];
const SKINS = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"];
const RECENT_KEY = "vychat_recent_emoji";

let dataPromise = null;
function loadEmojis() {
  dataPromise ||= import("emojibase-data/pt/compact.json").then((module) => (module.default || module).filter((emoji) => emoji.group !== undefined && emoji.group !== 2));
  return dataPromise;
}

export function recentEmojis() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
}

export function pushRecent(value) {
  const next = [value, ...recentEmojis().filter((item) => item !== value)].slice(0, 32);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

function withSkin(emoji, skin) {
  if (!skin || !emoji.skins) return emoji.unicode;
  return emoji.skins[skin - 1]?.unicode || emoji.unicode;
}

/**
 * mode="insert": emojis, kaomoji e símbolos (para o campo de texto).
 * mode="react": só emojis, abre com os rápidos em destaque.
 */
export default function EmojiPicker({ mode = "insert", onPick, onSticker, token, toast, chosen = [] }) {
  const [tab, setTab] = useState("emoji");
  const [emojis, setEmojis] = useState(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(-1);
  const [skin, setSkin] = useState(() => getPrefs().skinTone || 0);
  const [skinOpen, setSkinOpen] = useState(false);
  const gridRef = useRef(null);
  const recent = useMemo(recentEmojis, []);

  useEffect(() => {
    loadEmojis().then(setEmojis);
  }, []);

  const filtered = useMemo(() => {
    if (!emojis) return [];
    const normalized = query.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
    if (!normalized) return null;
    return emojis.filter((emoji) => `${emoji.label} ${(emoji.tags || []).join(" ")}`.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").includes(normalized)).slice(0, 160);
  }, [emojis, query]);

  function pick(value) {
    pushRecent(value);
    onPick(value);
  }

  function jump(id) {
    setGroup(id);
    setQuery("");
    const section = gridRef.current?.querySelector(`[data-group="${id}"]`);
    if (section) gridRef.current.scrollTo({ top: section.offsetTop - gridRef.current.offsetTop, behavior: "smooth" });
  }

  const quick = mode === "react" ? QUICK : null;

  return (
    <div className="emoji-panel" onMouseDown={(event) => event.target.tagName !== "INPUT" && event.preventDefault()}>
      {mode === "insert" && (
        <div className="emoji-tabs" role="tablist">
          {[["emoji", "☺"], ...(onSticker ? [["stickers", "▣"]] : []), ["kaomoji", ";-)"], ["symbols", "Ω"]].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)} title={{ emoji: "Emojis", stickers: "Figurinhas", kaomoji: "Kaomoji", symbols: "Símbolos" }[id]}>
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "emoji" && (
        <>
          {quick && (
            <div className="emoji-quick">
              {quick.map((value, index) => (
                <button key={value} className={chosen.includes(value) ? "chosen" : ""} style={{ "--i": index }} onClick={() => pick(value)}>{value}</button>
              ))}
            </div>
          )}
          <div className="emoji-search">
            <label className="search-field">
              <Search size={16} />
              <input autoFocus={mode === "insert"} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar emoji" />
            </label>
            <div className="skin-wrap">
              <button className="skin-btn" title="Tom de pele" onClick={() => setSkinOpen(!skinOpen)}>{SKINS[skin]}</button>
              {skinOpen && (
                <div className="skin-menu">
                  {SKINS.map((value, index) => (
                    <button key={value} className={index === skin ? "on" : ""} onClick={() => {
                      setSkin(index);
                      setPrefs({ skinTone: index });
                      setSkinOpen(false);
                    }}>{value}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="emoji-groups">
            <button className={group === -1 ? "on" : ""} title="Recentes" onClick={() => jump(-1)}><Clock3 size={17} /></button>
            {GROUPS.map(({ id, label, icon: Icon }) => (
              <button key={id} className={group === id ? "on" : ""} title={label} onClick={() => jump(id)}><Icon size={17} /></button>
            ))}
          </div>
          <div className="emoji-grid" ref={gridRef}>
            {!emojis && <p className="emoji-empty">Carregando…</p>}
            {filtered && (
              filtered.length ? (
                <div className="emoji-cells">{filtered.map((emoji) => (
                  <button key={emoji.hexcode} title={emoji.label} onClick={() => pick(withSkin(emoji, skin))}>{withSkin(emoji, skin)}</button>
                ))}</div>
              ) : <p className="emoji-empty">Nenhum emoji para “{query}”.</p>
            )}
            {emojis && !filtered && (
              <>
                <section data-group={-1}>
                  <h4>Recentes</h4>
                  {recent.length ? (
                    <div className="emoji-cells">{recent.map((value) => <button key={value} onClick={() => pick(value)}>{value}</button>)}</div>
                  ) : <p className="emoji-empty small">Os emojis que você usar aparecem aqui.</p>}
                </section>
                {GROUPS.map(({ id, label }) => (
                  <section key={id} data-group={id}>
                    <h4>{label}</h4>
                    <div className="emoji-cells">
                      {emojis.filter((emoji) => emoji.group === id).map((emoji) => (
                        <button key={emoji.hexcode} title={emoji.label} onClick={() => pick(withSkin(emoji, skin))}>{withSkin(emoji, skin)}</button>
                      ))}
                    </div>
                  </section>
                ))}
              </>
            )}
          </div>
        </>
      )}

      {tab === "stickers" && onSticker && <StickerTab token={token} toast={toast} onPick={onSticker} />}

      {tab === "kaomoji" && (
        <div className="emoji-grid">
          {KAOMOJI.map(([label, items]) => (
            <section key={label}>
              <h4>{label}</h4>
              <div className="kaomoji-cells">{items.map((value) => <button key={value} onClick={() => pick(value)}>{value}</button>)}</div>
            </section>
          ))}
        </div>
      )}

      {tab === "symbols" && (
        <div className="emoji-grid">
          {SYMBOLS.map(([label, items]) => (
            <section key={label}>
              <h4>{label}</h4>
              <div className="emoji-cells symbols">{items.map((value) => <button key={value} onClick={() => pick(value)}>{value}</button>)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
