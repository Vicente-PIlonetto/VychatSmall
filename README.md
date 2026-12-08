# VyChat Small

**English** · [Português](README.pt-BR.md)

Self-hosted team chat: real-time direct and group conversations, per-group **tasks** and **commissions**, **group voice calls with screen sharing**, voice-only channels, stickers and an installable mobile app (PWA). Everything runs on a single Node.js server with SQLite, plus an admin panel at `/admin`.

The interface is in Brazilian Portuguese.

![Group conversation with the tasks panel](docs/screenshots/conversa-pendencias.jpg)

> The screenshots in this README use made-up people and conversations.

## Features

### Conversations
- Real-time 1:1 and group chats (Socket.IO) with a **glass** look in three strengths. At the strongest, colors drift behind the glass and a light follows the mouse.
- "Seen" receipts, online status and "last seen".
- "typing…" and **"recording audio"**: while someone records, a pulsing red mic shows up in the chat, in the header and on their avatar in the list.
- Quoted replies, any-emoji reactions, edit, forward, pin, and delete for me or for everyone.
- Photos, videos, documents and voice notes (listen before sending, 1×/1.5×/2× playback), link previews, polls, @mentions and @everyone.
- Scheduled messages, disappearing messages and "Bora jogar?" game invites with a time and open slots.
- **Synced drafts**: start typing on your computer, keep going on your phone.
- **"Later" reminders**: flag a message to be reminded in 1 hour, tonight, tomorrow morning or at any time. The reminder arrives as a push notification and stays on the home screen.

| Home with "later" reminders | Someone recording audio |
| --- | --- |
| ![Home screen](docs/screenshots/inicio.jpg) | ![Recording indicator](docs/screenshots/gravando.jpg) |

### Photos and files
- **Editor before sending**: crop (with aspect ratios), rotate, flip, **draw**, **add text** and **blur** parts of the photo (a mosaic that really hides it).
- **Drag and drop** onto a glass drop zone that says what will happen; a single dropped photo opens straight in the editor.
- **Conversation gallery**: photos and videos in a grid by month, plus files and links tabs, a per-person filter and "jump to message".

| Image editor | Conversation gallery |
| --- | --- |
| ![Editor with drawing, text and blur](docs/screenshots/editor.jpg) | ![Gallery](docs/screenshots/galeria.jpg) |

### Group work
- Per-conversation **tasks**: assignee, due date, notes and status, grouped into overdue, today, upcoming and no due date. Any message can become a task from its menu.
- Per-group **commissions**: entries per person with amount, date and pending/paid, monthly totals and CSV export.
- Project description, group admins, join requests and system messages.

| Commissions | Stickers |
| --- | --- |
| ![Group commissions](docs/screenshots/comissoes.jpg) | ![Sticker tab](docs/screenshots/figurinhas.jpg) |

### Calls
- 1:1 and **group** voice calls: the call bar stays pinned while you keep browsing.
- **Screen sharing** with sound, in a floating window, with quality profiles.
- **Voice-only channels**, push-to-talk, per-person volume (up to 200%) and a **soundboard**.

![Voice channel with a shared screen](docs/screenshots/chamada-tela.jpg)

### Personalization and notifications
- Dark, graphite and light themes, accent colors, wallpapers, profile color and cover.
- Privacy blur for messages, names, photos and media (`Ctrl+Shift+B`).
- Push notifications even when the app is closed.
- **Message sounds**: "Vy" (bell), "Gota" (drop) or "Clássico", or **upload your own sound** (mp3, ogg, wav or m4a, up to 512 KB). Your own sound follows you to all your devices.

| Sound picker | Light theme |
| --- | --- |
| ![Notification settings](docs/screenshots/configuracoes.jpg) | ![Light theme](docs/screenshots/tema-claro.jpg) |

### Mobile (PWA)
- Installable on Android and iPhone (Share → Add to Home Screen), with notifications (iOS 16.4+ with the app installed).
- A dedicated mobile layout with bottom tabs, the device back button and swipe-to-reply.

| List | Conversation |
| --- | --- |
| <img src="docs/screenshots/celular-lista.jpg" width="280" alt="Conversation list on a phone"> | <img src="docs/screenshots/celular-conversa.jpg" width="280" alt="Conversation on a phone"> |

### Administration
A separate login at `/admin` for accounts, invites, the audit log and storage. The **Uso** (usage) tab shows messages per day, peak hours, who is active and storage per person. It only shows counts: admins never see conversation content.

![Usage panel](docs/screenshots/admin-uso.jpg)

| Sign-in | Accounts |
| --- | --- |
| ![Admin sign-in](docs/screenshots/admin-login.jpg) | ![Accounts panel](docs/screenshots/admin.jpg) |

## Installing on Ubuntu

```bash
cp .env.example .env
nano .env
chmod +x scripts/install.sh scripts/start.sh
./scripts/install.sh
./scripts/start.sh
```

Before real use, change `JWT_SECRET` and `ADMIN_PASSWORD` in `.env` and keep `SEED_DEMO_USERS=false`.

- Chat: `http://localhost:3000`
- Admin: `http://localhost:3000/admin`

## `.env` configuration

```env
PORT=3000
FUNNEL_HTTPS_PORT=443
HOST=0.0.0.0
UPLOAD_DIR=uploads
MAX_UPLOAD_SIZE=2147483648
APP_URL=http://localhost:3000
TRUST_PROXY=false
JWT_SECRET=change-this-secret
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
SEED_DEMO_USERS=true
DATABASE_FILE=backend/data/chat.sqlite
# Optional
# ICE_SERVERS=[{"urls":"turn:turn.example.com:3478","username":"u","credential":"s"}]
# VAPID_PUBLIC_KEY=...
# VAPID_PRIVATE_KEY=...
```

| Variable | What it does |
| --- | --- |
| `APP_URL` | Public address (use the Funnel `https://` URL). Also identifies the server in push notifications. |
| `TRUST_PROXY` | `true` when running behind Tailscale Funnel or another proxy. |
| `MAX_UPLOAD_SIZE` | Per-file limit in bytes (default 2 GB). |
| `SEED_DEMO_USERS` | Creates `usuario1` and `usuario2` (password `123456`) for testing. |
| `ICE_SERVERS` | STUN/TURN servers for calls, as JSON. Without it, Google's public STUN is used. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Push notification keys. If empty, they are generated on first run in `backend/data/vapid.json` (not committed). |

## Tailscale Funnel

Funnel serves the app over HTTPS, which the PWA, microphone, screen sharing and notifications need:

```bash
sudo tailscale up
tailscale funnel --bg --https=443 http://127.0.0.1:3000
```

Use `--https=8443` or `--https=10000` if port 443 is taken. The project also ships `scripts/funnel.sh` and `systemd/vychat-funnel.service`.

## Calls: limits and TURN

Calls connect participants directly to each other (mesh WebRTC); the server only handles signaling. It works well up to about 6 to 8 people per room. On very restrictive networks (some corporate networks and mobile data) the direct connection can fail; set up a TURN server (for example coturn) in `ICE_SERVERS`. Funnel does not relay media (UDP), so TURN needs its own open ports.

Screen sharing only works in desktop browsers; on a phone you can join the call and watch.

## systemd service

Copy the project to `/opt/chat-empresa` or adjust `WorkingDirectory` and `ExecStart` in `systemd/chat-empresa.service`.

```bash
sudo cp systemd/chat-empresa.service /etc/systemd/system/
sudo cp systemd/vychat-funnel.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chat-empresa
sudo systemctl enable --now vychat-funnel
```

## Development

```bash
npm install
npm run install:all
npm run dev
```

Vite serves the frontend in development mode and proxies to the backend.

Tests: `npm test --prefix backend` and `npm test --prefix frontend`.

The server serves `frontend/dist` directly. After `npm run build --prefix frontend`, restart the backend too so the frontend and server stay on the same version. Open tabs get a "new version available" notice.

## Project layout

```text
backend/src
  server.js            Express + Socket.IO, reminder and scheduled-message loop
  routes/api.js        chat API (messages, groups, tasks, commissions, stickers, drafts, reminders)
  routes/admin.js      admin panel API (accounts, invites, storage, usage)
  socket/index.js      presence, read receipts, typing/recording
  socket/voice.js      voice rooms and WebRTC signaling
  db/                  SQLite (better-sqlite3) and business rules
  push.js              Web Push notifications
frontend/src
  chat/                chat screens (list, conversation, editor, gallery, tasks, calls, settings)
  admin/               admin panel (including the usage charts)
  ui/                  components (avatar, menus, emoji, zoom)
  lib/                 API, preferences, sounds, drafts, crop/marks math, voice, push
```

Database backup: use SQLite's backup API (copying only the `.sqlite` file misses what is still in the `-wal` file):

```bash
cd backend && node -e "require('better-sqlite3')('data/chat.sqlite').backup('../backup.sqlite')"
```
