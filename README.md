# VyChat Small

Chat corporativo auto-hospedado com React, Vite, Node.js, Express, Socket.IO, WebRTC, upload de arquivos e painel admin em `/admin` na mesma porta.

## Instalação no Ubuntu

```bash
cp .env.example .env
nano .env
chmod +x scripts/install.sh scripts/start.sh
./scripts/install.sh
```

Antes de produção, troque `JWT_SECRET` e `ADMIN_PASSWORD` no `.env`.

## Configuração `.env`

```env
PORT=3000
FUNNEL_HTTPS_PORT=443
HOST=0.0.0.0
UPLOAD_DIR=uploads
MAX_UPLOAD_SIZE=2147483648
APP_URL=http://localhost:3000
TRUST_PROXY=false
JWT_SECRET=troque-este-segredo
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
SEED_DEMO_USERS=true
DATABASE_FILE=backend/data/chat.sqlite
```

O limite de upload padrão é `2147483648` bytes, equivalente a 2GB por arquivo.

Com `SEED_DEMO_USERS=true`, o sistema cria `usuario1` e `usuario2`, ambos com senha `123456`, para teste rápido. Em produção, altere para `SEED_DEMO_USERS=false`.

## Execução manual

```bash
npm install --prefix backend
npm install --prefix frontend
npm run build --prefix frontend
./scripts/start.sh
```

Chat principal:

```text
http://localhost:3000
```

Admin:

```text
http://localhost:3000/admin
```

## Desenvolvimento

```bash
npm install
npm run install:all
npm run dev
```

O Vite sobe o frontend em modo desenvolvimento e faz proxy para o backend.

## Tailscale

O app escuta em `0.0.0.0`, então pode ser acessado pelo IP Tailscale do servidor sem domínio:

```text
http://IP_TAILSCALE:3000
http://IP_TAILSCALE:3000/admin
```

Instale e autentique o Tailscale no Ubuntu fora do projeto:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale ip -4
```

Para publicar via Tailscale Funnel, o projeto inclui `scripts/funnel.sh` e `systemd/vychat-funnel.service`. O Funnel abre HTTPS na porta `443` e encaminha para `localhost:$PORT`, mantendo React em `/`, API em `/api` e Socket.IO em `/socket.io`.

Na primeira vez, pode ser necessário aprovar o Funnel no navegador:

```bash
sudo tailscale funnel --https=443 localhost:3000
```

Depois de aprovado, use o serviço systemd abaixo para iniciar junto com o servidor.

## PWA

O frontend inclui manifest e service worker. Em `localhost` ou via HTTPS pelo Tailscale Funnel, o navegador pode oferecer a instalação do VyChat Small como aplicativo.

## Serviço systemd

Copie o projeto para `/opt/chat-empresa` ou ajuste `WorkingDirectory` e `ExecStart` em `systemd/chat-empresa.service`.

```bash
sudo cp systemd/chat-empresa.service /etc/systemd/system/
sudo cp systemd/vychat-funnel.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable chat-empresa
sudo systemctl enable vychat-funnel
sudo systemctl start chat-empresa
sudo systemctl start vychat-funnel
sudo systemctl status chat-empresa
sudo systemctl status vychat-funnel
```

Se o projeto não estiver em `/opt/chat-empresa`, ajuste `WorkingDirectory` e `ExecStart` nos dois arquivos em `systemd/` antes de copiar para `/etc/systemd/system/`.

## Funcionalidades

- Chat 1:1 e grupos.
- Mensagens em tempo real com Socket.IO.
- Indicador online/offline.
- Notificação visual de novas mensagens.
- Responder mensagens.
- Editar mensagens próprias com indicação `editada`.
- Upload de imagens, vídeos, PDFs, documentos e arquivos gerais.
- Preview de imagens e vídeos.
- Download de anexos.
- Janelas flutuantes de conversa.
- Chamadas de voz WebRTC com sinalização via Socket.IO.
- Painel admin em `/admin` para usuários e senhas.
- PWA instalável pelo navegador.
- SQLite inicial com camada pronta para migração futura para PostgreSQL.

## Observações

O WebRTC usa STUN público do Google para descoberta de rota. Em algumas redes restritas, chamadas P2P podem exigir um servidor TURN próprio no futuro.
