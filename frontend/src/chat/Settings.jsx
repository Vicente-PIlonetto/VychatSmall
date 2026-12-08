import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bell, Check, Mic, EyeOff, ImagePlus, LogOut, Share, Smartphone, SquarePlus, MessageSquareText, Palette, Pencil, UserRound } from "lucide-react";
import { api } from "../lib/api.js";
import { nameColor } from "../lib/format.js";
import { ACCENTS, BLUR_OPTIONS, THEMES, WALLPAPERS, usePrefs } from "../lib/prefs.js";
import { disablePush, enablePush, isIos, pushStatus, testNotification } from "../lib/push.js";
import { IconButton, Spinner } from "../ui/index.jsx";
import { CUSTOM_MAX_SECONDS, NOTIFY_SOUNDS, loadCustomSound, playSound } from "../lib/sound.js";
import { keyLabel } from "../lib/keys.js";
import { promptInstall, useInstall } from "../lib/install.js";
import { PhotoPicker } from "./Sidebar.jsx";

const SECTIONS = [
  { id: "perfil", label: "perfil", icon: UserRound, hint: "nome, recado e foto" },
  { id: "personalizacao", label: "personalização", icon: Palette, hint: "tema, cor, papel de parede, texto" },
  { id: "privacidade", label: "privacidade", icon: EyeOff, hint: "desfoque automático da tela" },
  { id: "notificacoes", label: "notificações", icon: Bell, hint: "avisos de mensagens" },
  { id: "conversas", label: "conversas", icon: MessageSquareText, hint: "teclado e envio" },
  { id: "chamadas", label: "chamadas", icon: Mic, hint: "push-to-talk" },
  { id: "instalar", label: "instalar app", icon: Smartphone, hint: "VyChat como aplicativo" },
  { id: "conta", label: "conta", icon: LogOut, hint: "sair deste aparelho" }
];

export default function Settings({ onClose, ...props }) {
  const wide = window.matchMedia("(min-width: 761px)").matches;
  const [section, setSection] = useState(wide ? "perfil" : null);

  return (
    <div className="settings">
      <aside className={`settings-nav ${section ? "has-section" : ""}`}>
        <header className="page-head">
          <IconButton label="Voltar" className="back-round" onClick={onClose}><ArrowLeft size={20} /></IconButton>
          <h1>configurações</h1>
        </header>
        <nav>
          {SECTIONS.map(({ id, label, icon: Icon, hint }, index) => (
            <button key={id} className={`settings-link ${section === id ? "on" : ""}`} style={{ "--i": index }} onClick={() => setSection(id)}>
              <span className="settings-tile"><Icon size={22} /></span>
              <span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </span>
            </button>
          ))}
        </nav>
      </aside>
      <main className={`settings-body ${section ? "open" : ""}`} key={section || "none"}>
        {section && (
          <header className="page-head sub">
            <IconButton label="Voltar" className="back-round only-mobile" onClick={() => setSection(null)}><ArrowLeft size={20} /></IconButton>
            <h2>{SECTIONS.find((item) => item.id === section)?.label}</h2>
          </header>
        )}
        {section === "perfil" && <Profile {...props} />}
        {section === "personalizacao" && <Appearance {...props} />}
        {section === "privacidade" && <Privacy />}
        {section === "notificacoes" && <Notifications {...props} />}
        {section === "conversas" && <Chats />}
        {section === "chamadas" && <Calls />}
        {section === "instalar" && <InstallSection />}
        {section === "conta" && <Account {...props} />}
      </main>
    </div>
  );
}

const PROFILE_COLORS = ["#ff5c8a", "#ff7a45", "#ffb020", "#34c759", "#14c2b5", "#2e9bff", "#4f6bff", "#8b5cff", "#d65cff", "#9aa3b5"];

function Profile({ token, me, onProfileSaved, toast }) {
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState({ displayName: me.displayName, about: me.about || "" });
  const [uploading, setUploading] = useState(false);

  async function save(field) {
    const value = values[field].trim();
    if (field === "displayName" && !value) return;
    try {
      const data = await api("/api/me", { token, method: "PATCH", json: { [field]: value } });
      onProfileSaved(data.user);
      setEditing(null);
      toast("Perfil atualizado.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function changePhoto({ file }) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("avatar", file);
      const data = await api("/api/me/avatar", { token, method: "PATCH", body });
      onProfileSaved(data.user);
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setUploading(false);
    }
  }

  const field = (key, label, max, empty) => (
    <div className="setting-row column">
      <span className="setting-label">{label}</span>
      {editing === key ? (
        <div className="inline-edit">
          <input
            autoFocus
            maxLength={max}
            value={values[key]}
            onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") save(key);
              if (event.key === "Escape") {
                event.stopPropagation();
                event.preventDefault();
                setEditing(null);
              }
            }}
          />
          <span className="counter">{max - values[key].length}</span>
          <IconButton label="Salvar" onClick={() => save(key)}><Check size={18} /></IconButton>
        </div>
      ) : (
        <div className="inline-value">
          <span className="setting-value">{values[key] || <em className="muted">{empty}</em>}</span>
          <IconButton label={`Editar ${label}`} onClick={() => setEditing(key)}><Pencil size={17} /></IconButton>
        </div>
      )}
    </div>
  );

  async function saveColor(color) {
    try {
      const data = await api("/api/me", { token, method: "PATCH", json: { color } });
      onProfileSaved(data.user);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function changeCover(file) {
    if (!file) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.append("cover", file);
      const data = await api("/api/me/cover", { token, method: "PATCH", body });
      onProfileSaved(data.user);
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setUploading(false);
    }
  }

  async function removeCover() {
    try {
      const data = await api("/api/me/cover", { token, method: "DELETE" });
      onProfileSaved(data.user);
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const myColor = me.color || nameColor(me.id);
  return (
    <section className="settings-section">
      <div className="profile-cover" style={{ "--tile": myColor, backgroundImage: me.coverUrl ? `url("${me.coverUrl}")` : undefined }}>
        <span className="profile-cover-actions">
          <label className="btn ghost small">
            <ImagePlus size={15} /> {me.coverUrl ? "Trocar capa" : "Pôr capa"}
            <input type="file" accept="image/*" hidden onChange={(event) => { changeCover(event.target.files?.[0]); event.target.value = ""; }} />
          </label>
          {me.coverUrl && <button className="btn ghost small" onClick={removeCover}>Tirar</button>}
        </span>
      </div>
      <div className={`profile-photo on-cover ${uploading ? "is-uploading" : ""}`}>
        <PhotoPicker url={me.avatarUrl} name={me.displayName} tint={me.id} onPick={changePhoto} />
      </div>
      <div className="setting-row column">
        <span className="setting-label">sua cor</span>
        <small className="muted">Pinta seu nome nos grupos, sua bolinha e a luz da conversa de quem fala com você.</small>
        <div className="color-swatches" role="radiogroup" aria-label="Sua cor">
          {PROFILE_COLORS.map((color) => (
            <button key={color} role="radio" aria-checked={me.color === color} aria-label={color} className={me.color === color ? "on" : ""} style={{ "--c": color }} onClick={() => saveColor(color)} />
          ))}
          <label className={`swatch-custom ${me.color && !PROFILE_COLORS.includes(me.color) ? "on" : ""}`} style={{ "--c": myColor }} title="Outra cor">
            <input type="color" value={myColor} onChange={(event) => saveColor(event.target.value)} />
          </label>
          {me.color && <button className="btn ghost small" onClick={() => saveColor(null)}>Automática</button>}
        </div>
      </div>
      {field("displayName", "nome", 40, "")}
      {field("about", "recado", 140, "Sem recado")}
      <div className="setting-row column">
        <span className="setting-label">usuário</span>
        <span className="setting-value">@{me.username}</span>
      </div>
    </section>
  );
}

function Appearance({ token, toast }) {
  const [prefs, setPrefs] = usePrefs();
  const [uploading, setUploading] = useState(false);
  const wallInput = useRef(null);

  async function chooseWallpaper(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("Escolha um arquivo de imagem.", "error");
    setUploading(true);
    try {
      const body = new FormData();
      body.append("avatar", file);
      const { avatarUrl } = await api("/api/avatars", { token, method: "POST", body });
      setPrefs({ wallpaper: "custom", wallpaperUrl: avatarUrl, wallpaperDim: prefs.wallpaperUrl ? prefs.wallpaperDim : 30 });
      toast("Papel de parede atualizado.");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setUploading(false);
    }
  }
  return (
    <section className="settings-section">
      <div className="setting-group">
        <span className="setting-label">tema</span>
        <div className="theme-tiles">
          {THEMES.map((theme) => (
            <button key={theme.id} className={`theme-tile t-${theme.id} ${prefs.theme === theme.id ? "on" : ""}`} onClick={() => setPrefs({ theme: theme.id })}>
              <span className="theme-sample"><i /><i /><i /></span>
              <span>{theme.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="setting-row">
        <span>
          <strong>Efeito vidro</strong>
          <small>{{ light: "Leve: vidro sobre a luz da conversa, rápido em qualquer aparelho.", medium: "Médio: a luz se move devagar e as bolhas ganham brilho. Leve para a maioria dos PCs.", max: "Máximo: desfoque real atrás de tudo e luz em movimento. Mais bonito, mais pesado.", off: "Desligado: superfícies sólidas." }[prefs.fx] || ""}</small>
        </span>
      </div>
      <div className="segmented fx-choices" role="radiogroup" aria-label="Efeito vidro">
        {[["off", "Desligado"], ["light", "Leve"], ["medium", "Médio"], ["max", "Máximo"]].map(([id, label]) => (
          <button key={id} role="radio" aria-checked={prefs.fx === id} className={prefs.fx === id ? "on" : ""} onClick={() => setPrefs({ fx: id })}>{label}</button>
        ))}
      </div>
      <div className="setting-group">
        <span className="setting-label">cor de destaque</span>
        <div className="accent-grid">
          {ACCENTS.map((accent, index) => (
            <button
              key={accent.id}
              className={`accent-tile ${prefs.accent === accent.id ? "on" : ""}`}
              style={{ "--tile": accent.value, "--i": index }}
              aria-label={accent.label}
              title={accent.label}
              onClick={() => setPrefs({ accent: accent.id })}
            >
              {prefs.accent === accent.id && <Check size={20} />}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-group">
        <span className="setting-label">papel de parede da conversa</span>
        <div className="wall-grid">
          <button
            className={`wall-tile w-custom ${prefs.wallpaper === "custom" ? "on" : ""}`}
            onClick={() => (prefs.wallpaperUrl && prefs.wallpaper !== "custom" ? setPrefs({ wallpaper: "custom" }) : wallInput.current?.click())}
          >
            <span className="wall-sample" style={prefs.wallpaperUrl ? { backgroundImage: `url("${prefs.wallpaperUrl}")` } : undefined}>
              {uploading ? <Spinner /> : !prefs.wallpaperUrl && <ImagePlus size={26} />}
            </span>
            <span>Sua imagem</span>
          </button>
          <input ref={wallInput} type="file" accept="image/*" hidden onChange={(event) => {
            chooseWallpaper(event.target.files?.[0]);
            event.target.value = "";
          }} />
          {WALLPAPERS.map((wall, index) => (
            <button key={wall.id} className={`wall-tile w-${wall.id} ${prefs.wallpaper === wall.id ? "on" : ""}`} style={{ "--i": index }} onClick={() => setPrefs({ wallpaper: wall.id })}>
              <span className="wall-sample"><i className="b1" /><i className="b2" /></span>
              <span>{wall.label}</span>
            </button>
          ))}
        </div>
        {prefs.wallpaper === "custom" && (
          <div className="wall-custom-actions">
            <button className="btn ghost small" onClick={() => wallInput.current?.click()} disabled={uploading}>Trocar imagem</button>
            <label className="range-row">
              <span>Desfocar imagem</span>
              <input type="range" min="0" max="20" step="1" value={prefs.wallpaperBlur} onChange={(event) => setPrefs({ wallpaperBlur: Number(event.target.value) })} />
              <span className="range-value">{prefs.wallpaperBlur}px</span>
            </label>
          </div>
        )}
        {prefs.wallpaper !== "none" && (
          <label className="range-row">
            <span>Escurecer</span>
            <input type="range" min="0" max="80" step="5" value={prefs.wallpaperDim} onChange={(event) => setPrefs({ wallpaperDim: Number(event.target.value) })} />
            <span className="range-value">{prefs.wallpaperDim}%</span>
          </label>
        )}
      </div>
      <div className="setting-group">
        <span className="setting-label">tamanho do texto</span>
        <div className="segmented">
          {[["small", "Menor"], ["normal", "Normal"], ["large", "Maior"]].map(([id, label]) => (
            <button key={id} className={prefs.textSize === id ? "on" : ""} onClick={() => setPrefs({ textSize: id })}>{label}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

function Privacy() {
  const [prefs, setPrefs] = usePrefs();
  const blur = prefs.blur || {};
  const anyOn = Object.values(blur).some(Boolean);
  return (
    <section className="settings-section">
      <div className="setting-note">
        <strong>Desfoque automático</strong>
        <p>Borra o que você escolher para quem olha a sua tela. O conteúdo aparece ao passar o mouse (ou tocar, no celular).</p>
      </div>
      <div className="setting-row">
        <span>
          <strong>Desfocar tudo</strong>
          <small>Liga ou desliga todas as opções abaixo de uma vez.</small>
        </span>
        <Toggle
          on={BLUR_OPTIONS.every((option) => blur[option.id])}
          label="Desfocar tudo"
          onChange={() => {
            const all = BLUR_OPTIONS.every((option) => blur[option.id]);
            setPrefs({ blur: Object.fromEntries(BLUR_OPTIONS.map((option) => [option.id, !all])) });
          }}
        />
      </div>
      {BLUR_OPTIONS.map((option) => (
        <div key={option.id} className="setting-row">
          <span>
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </span>
          <Toggle on={Boolean(blur[option.id])} label={option.label} onChange={() => setPrefs({ blur: { ...blur, [option.id]: !blur[option.id] } })} />
        </div>
      ))}
      {anyOn && (
        <div className="setting-group">
          <span className="setting-label">revelar</span>
          <div className="segmented">
            {[["hover", "Ao passar o mouse"], ["window", "Quando a janela estiver em foco"]].map(([id, label]) => (
              <button key={id} className={prefs.blurReveal === id ? "on" : ""} onClick={() => setPrefs({ blurReveal: id })}>{label}</button>
            ))}
          </div>
          <p className="hint">Atalho: <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>B</kbd> liga e desliga o desfoque de tudo.</p>
        </div>
      )}
    </section>
  );
}

function Notifications({ token, toast, onPushChange }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushStatus().then(setStatus);
  }, []);

  async function toggle() {
    setBusy(true);
    try {
      if (status === "on") {
        await disablePush(token);
        onPushChange(false);
        toast("Notificações desativadas neste aparelho.");
      } else {
        await enablePush(token);
        onPushChange(true);
        toast("Notificações ativadas.");
      }
    } catch (error) {
      toast(error.message, "error");
    }
    setStatus(await pushStatus());
    setBusy(false);
  }

  return (
    <section className="settings-section">
      {status === null && <Spinner />}
      {status === "install" && (
        <div className="setting-note">
          <strong>No iPhone, instale o app primeiro.</strong>
          <p>Toque em Compartilhar e depois em “Adicionar à Tela de Início”. Abra o VyChat pelo ícone e volte aqui para ativar.</p>
        </div>
      )}
      {status === "unsupported" && (
        <div className="setting-note"><p>Este navegador não recebe notificações. Use Chrome, Edge, Firefox ou Safari atualizados.</p></div>
      )}
      {status === "denied" && (
        <div className="setting-note">
          <strong>As notificações estão bloqueadas.</strong>
          <p>Libere nas permissões do site (ícone do cadeado ao lado do endereço) e recarregue a página.</p>
        </div>
      )}
      {(status === "on" || status === "off") && (
        <>
          <div className="setting-row">
            <span>
              <strong>Avisar novas mensagens</strong>
              <small>Chega mesmo com o app fechado. Vale só para este aparelho.</small>
            </span>
            <Toggle on={status === "on"} disabled={busy} onChange={toggle} label="Avisar novas mensagens" />
          </div>
          {status === "on" && (
            <div className="setting-row">
              <span>
                <strong>Testar</strong>
                <small>Mostra uma notificação de exemplo agora.</small>
              </span>
              <button className="btn ghost small" onClick={() => testNotification().catch((error) => toast(error.message, "error"))}>Enviar teste</button>
            </div>
          )}
        </>
      )}
      <SoundToggle token={token} toast={toast} />
      {isIos() && status !== "install" && <p className="hint">No iPhone, as notificações só chegam pelo app instalado na tela de início.</p>}
    </section>
  );
}

function SoundToggle({ token, toast }) {
  const [prefs, setPrefs] = usePrefs();
  const [mine, setMine] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => {
    api("/api/me/notify-sound", { token }).then(({ sound }) => setMine(sound)).catch(() => setMine(null));
  }, [token]);

  function choose(style) {
    setPrefs({ notifySound: style, sounds: true });
    setTimeout(() => playSound("message", style), 60);
  }

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    try {
      // Confere se dá para tocar antes de mandar, e avisa se for longo.
      const audio = new (window.AudioContext || window.webkitAudioContext)();
      const buffer = await audio.decodeAudioData(await file.arrayBuffer()).catch(() => null);
      audio.close?.();
      if (!buffer) throw new Error("Não consegui tocar esse arquivo. Tente mp3, ogg, wav ou m4a.");
      const body = new FormData();
      body.append("file", file);
      const { sound } = await api("/api/me/notify-sound", { token, method: "PUT", body });
      setMine(sound);
      await loadCustomSound(token, sound.updatedAt);
      choose("custom");
      toast(buffer.duration > CUSTOM_MAX_SECONDS ? `Pronto! Ele tem ${Math.round(buffer.duration)}s; toca só os primeiros ${CUSTOM_MAX_SECONDS}.` : "Pronto! Esse é o seu som agora.");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove() {
    await api("/api/me/notify-sound", { token, method: "DELETE" }).catch(() => {});
    setMine(null);
    loadCustomSound(token, null);
    if (prefs.notifySound === "custom") setPrefs({ notifySound: "vy" });
  }

  return (
    <>
    <div className="setting-row">
      <span>
        <strong>Sons</strong>
        <small>Toque curto ao chegar mensagem ou pendência enquanto o VyChat está aberto.</small>
      </span>
      <span className="row-actions">
        <button className="btn ghost small" onClick={() => {
          setPrefs({ sounds: true });
          setTimeout(() => playSound("message"), 50);
        }}>Ouvir</button>
        <Toggle on={prefs.sounds} label="Sons" onChange={() => setPrefs({ sounds: !prefs.sounds })} />
      </span>
    </div>
    {prefs.sounds && (
      <div className="setting-row column notify-sound-pick">
        <span>
          <strong>Som das mensagens</strong>
          <small>Toque para ouvir e escolher. O personalizado vale em todos os seus aparelhos.</small>
        </span>
        <div className="sound-choices" role="radiogroup" aria-label="Som das mensagens">
          {NOTIFY_SOUNDS.map(([id, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={(prefs.notifySound || "vy") === id}
              className={(prefs.notifySound || "vy") === id ? "on" : ""}
              disabled={id === "custom" && !mine}
              title={id === "custom" && !mine ? "Envie um som primeiro" : undefined}
              onClick={() => choose(id)}
            >{label}</button>
          ))}
        </div>
        <div className="custom-sound">
          <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(event) => upload(event.target.files?.[0])} />
          {mine ? (
            <>
              <span className="custom-sound-name ellipsis">🎵 {mine.name}</span>
              <button className="btn ghost small" onClick={() => playSound("message", "custom")}>Ouvir</button>
              <button className="btn ghost small" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? <Spinner size={14} /> : "Trocar"}</button>
              <button className="btn ghost small danger" onClick={remove}>Remover</button>
            </>
          ) : (
            <button className="btn ghost small" disabled={busy || mine === undefined} onClick={() => fileRef.current?.click()}>{busy ? <Spinner size={14} /> : "Enviar meu som"}</button>
          )}
          <small>mp3, ogg, wav ou m4a · até 512 KB · toca até {CUSTOM_MAX_SECONDS}s</small>
        </div>
      </div>
    )}
    {prefs.sounds && (
      <div className="sound-samples">
        {[["message", "Mensagem"], ["mention", "Te marcaram"], ["active", "Conversa aberta"], ["sent", "Enviar"]].map(([kind, label]) => (
          <button key={kind} className="chip-btn" onClick={() => playSound(kind)}>{label}</button>
        ))}
      </div>
    )}
    <div className="setting-row">
      <span>
        <strong>Som ao enviar</strong>
        <small>Um "blip" curto quando sua mensagem sai.</small>
      </span>
      <Toggle on={prefs.sendSound} label="Som ao enviar" onChange={() => setPrefs({ sendSound: !prefs.sendSound })} />
    </div>
    <div className="setting-row">
      <span>
        <strong>Vibrar</strong>
        <small>No celular: ao enviar, reagir e quando chega mensagem de outra conversa.</small>
      </span>
      <Toggle on={prefs.vibrate} label="Vibrar" onChange={() => setPrefs({ vibrate: !prefs.vibrate })} />
    </div>
    </>
  );
}

function Calls() {
  const [prefs, setPrefs] = usePrefs();
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return undefined;
    const pick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code !== "Escape") setPrefs({ pttKey: event.code });
      setRecording(false);
    };
    window.addEventListener("keydown", pick, true);
    return () => window.removeEventListener("keydown", pick, true);
  }, [recording, setPrefs]);

  return (
    <section className="settings-section">
      <div className="setting-row">
        <span>
          <strong>Push-to-talk</strong>
          <small>O microfone só abre enquanto você segura a tecla. No celular, segure o botão do microfone na barra da chamada.</small>
        </span>
        <Toggle on={prefs.pushToTalk} onChange={() => setPrefs({ pushToTalk: !prefs.pushToTalk })} label="Push-to-talk" />
      </div>
      <div className="setting-row">
        <span>
          <strong>Tecla</strong>
          <small>Não funciona enquanto você digita numa caixa de texto.</small>
        </span>
        <button className={`btn ${recording ? "primary" : "ghost"} key-capture`} onClick={() => setRecording(true)}>
          {recording ? "aperte uma tecla…" : <kbd>{keyLabel(prefs.pttKey)}</kbd>}
        </button>
      </div>
      <div className="setting-row column">
        <span className="setting-label">volume das pessoas</span>
        <p className="muted small-hint">Durante a chamada, toque no avatar de alguém na barra da chamada para ajustar o volume dessa pessoa (até 200%). Fica salvo neste aparelho. No iPhone o volume por pessoa não funciona.</p>
      </div>
    </section>
  );
}

function Chats() {
  const [prefs, setPrefs] = usePrefs();
  return (
    <section className="settings-section">
      <div className="setting-row">
        <span>
          <strong>Enter envia a mensagem</strong>
          <small>Desligado, Enter quebra a linha e o envio é pelo botão. Shift+Enter sempre quebra a linha.</small>
        </span>
        <Toggle on={prefs.enterToSend} onChange={() => setPrefs({ enterToSend: !prefs.enterToSend })} label="Enter envia a mensagem" />
      </div>
      <div className="setting-row">
        <span>
          <strong>Reação de dois cliques</strong>
          <small>Dois cliques (ou dois toques) numa mensagem reagem com este emoji.</small>
        </span>
        <span className="quick-reaction-pick" role="radiogroup" aria-label="Reação de dois cliques">
          {["❤️", "😂", "🔥", "👍", "😮", "💀"].map((emoji) => (
            <button key={emoji} role="radio" aria-checked={prefs.quickReaction === emoji} className={prefs.quickReaction === emoji ? "on" : ""} onClick={() => setPrefs({ quickReaction: emoji })}>{emoji}</button>
          ))}
        </span>
      </div>
      <div className="setting-row column">
        <span className="setting-label">atalhos</span>
        <p className="shortcut-list">
          <span><kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>N</kbd> nova conversa</span>
          <span><kbd>Esc</kbd> fecha a conversa ou o painel aberto</span>
          <span><kbd>↑</kbd> no campo vazio edita sua última mensagem</span>
        </p>
      </div>
    </section>
  );
}

export function InstallSteps() {
  return (
    <ol className="install-steps">
      <li><span className="step-icon"><Share size={18} /></span><span>No Safari, toque em <strong>Compartilhar</strong> (na barra de baixo).</span></li>
      <li><span className="step-icon"><SquarePlus size={18} /></span><span>Role e toque em <strong>Adicionar à Tela de Início</strong>.</span></li>
      <li><span className="step-icon"><Smartphone size={18} /></span><span>Abra o <strong>VyChat</strong> pelo ícone novo e ative as notificações em Configurações.</span></li>
    </ol>
  );
}

function InstallSection() {
  const state = useInstall();
  return (
    <section className="settings-section">
      {state === "installed" && (
        <div className="setting-note"><strong>O VyChat já está instalado neste aparelho.</strong><p>Abra pelo ícone para usar em tela cheia, com notificações e ícone com contador.</p></div>
      )}
      {state === "prompt" && (
        <div className="setting-row">
          <span>
            <strong>Instalar o VyChat</strong>
            <small>Vira um aplicativo com ícone próprio, abre em tela cheia e recebe notificações.</small>
          </span>
          <button className="btn primary" onClick={promptInstall}><Smartphone size={16} /> Instalar</button>
        </div>
      )}
      {state === "ios" && (
        <>
          <div className="setting-note"><strong>No iPhone e iPad a instalação é pelo Safari.</strong><p>Depois de instalado, o VyChat recebe notificações (iOS 16.4 ou mais novo).</p></div>
          <InstallSteps />
        </>
      )}
      {state === "manual" && (
        <div className="setting-note">
          <strong>Instale pelo menu do navegador.</strong>
          <p>No Chrome ou Edge: menu ⋮ → “Instalar app” (ou ícone de instalar na barra de endereço). No Android: menu ⋮ → “Adicionar à tela inicial”. No Firefox do computador não há instalação.</p>
        </div>
      )}
    </section>
  );
}

function Account({ token, me, socket, onLogout, onSession, toast }) {
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);

  async function changePassword(event) {
    event.preventDefault();
    if (form.next.length < 6) return toast("A nova senha precisa ter pelo menos 6 caracteres.", "error");
    if (form.next !== form.confirm) return toast("A confirmação não bate com a nova senha.", "error");
    setBusy(true);
    try {
      const data = await api("/api/me/password", { token, method: "POST", json: { current: form.current, next: form.next }, headers: { "X-Socket-Id": socket?.id || "" } });
      onSession(data);
      setForm({ current: "", next: "", confirm: "" });
      toast("Senha alterada. Os outros aparelhos foram desconectados.");
    } catch (error) {
      toast(error.message, "error");
    }
    setBusy(false);
  }

  async function logoutOthers() {
    try {
      const data = await api("/api/me/logout-others", { token, method: "POST", headers: { "X-Socket-Id": socket?.id || "" } });
      onSession(data);
      toast("Pronto: só este aparelho continua conectado.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  return (
    <section className="settings-section">
      <form className="setting-group" onSubmit={changePassword}>
        <span className="setting-label">trocar senha</span>
        <label className="field"><span>Senha atual</span><input type="password" autoComplete="current-password" value={form.current} onChange={(event) => setForm({ ...form, current: event.target.value })} /></label>
        <div className="form-row">
          <label className="field"><span>Nova senha</span><input type="password" autoComplete="new-password" value={form.next} onChange={(event) => setForm({ ...form, next: event.target.value })} /></label>
          <label className="field"><span>Confirmar</span><input type="password" autoComplete="new-password" value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} /></label>
        </div>
        <button className="btn primary" disabled={busy || !form.current || !form.next}>{busy ? <Spinner /> : "Salvar nova senha"}</button>
      </form>
      <div className="setting-row">
        <span>
          <strong>Sair dos outros aparelhos</strong>
          <small>Desconecta todos os navegadores e celulares onde você entrou, menos este.</small>
        </span>
        <button className="btn ghost" onClick={logoutOthers}>Desconectar</button>
      </div>
      <div className="setting-row">
        <span>
          <strong>Sair</strong>
          <small>Desconecta @{me.username} deste aparelho e para as notificações aqui.</small>
        </span>
        <button className="btn danger" onClick={onLogout}><LogOut size={16} /> Sair</button>
      </div>
    </section>
  );
}

export function Toggle({ on, onChange, disabled, label }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? "on" : ""}`} disabled={disabled} onClick={onChange}>
      <i />
    </button>
  );
}
