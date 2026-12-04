# VyChat Small

Chat da equipe auto-hospedado: conversas e grupos em tempo real, **pendências** e **comissões** por grupo, **chamadas de voz em grupo com compartilhamento de tela**, canais só de voz, figurinhas e app instalável no celular (PWA). Tudo roda num único servidor Node.js com SQLite, com painel de administração em `/admin`.

![Conversa em grupo com o painel de pendências](docs/screenshots/conversa-pendencias.png)

> As imagens deste README foram geradas com dados fictícios.

## Funcionalidades

### Conversas
- Conversas 1:1 e em grupo em tempo real (Socket.IO).
- Confirmação de leitura: ✓ enviada, ✓✓ entregue, ✓✓ colorido quando lida (também em grupo).
- "digitando…" / "gravando áudio…", online e "visto por último".
- Responder com citação (com miniatura de foto ou figurinha), reagir com qualquer emoji, editar até 15 minutos, apagar para mim ou para todos (até 48 h; admins do grupo podem apagar a de qualquer um).
- Formatação `*negrito*`, `_itálico_`, `~riscado~`, `` `código` `` e links clicáveis.
- Fotos, vídeos, documentos e mensagens de voz (ouvir antes de enviar, velocidade 1×/1,5×/2×). Visualizador de fotos com zoom (toque, pinça, roda do mouse).
- Painel de emojis no estilo do Windows (Win + .) com busca em português, kaomoji, símbolos e **figurinhas** (pacote próprio + criar a partir de qualquer imagem).
- Conversas fixadas, filtros (não lidas, grupos), busca na conversa, rascunhos e modo foco (esconde a barra lateral, `Ctrl+Shift+F`).

### Trabalho em grupo
- **Pendências** por conversa: responsável, prazo, notas e situação (a fazer / em andamento / concluída). Separadas em atrasadas, para hoje, próximas e sem prazo. Qualquer mensagem vira pendência pelo menu dela.
- Aba **pendências** com tudo que está com você em todos os grupos.
- **Comissões** por grupo: lançamentos por pessoa com valor, data e pendente/pago, totais por mês e exportação para planilha (CSV). Admins do grupo lançam e veem todas; cada participante vê só as próprias.
- Descrição do projeto, admins, pedidos para entrar no grupo e mensagens de sistema ("Ana adicionou Caio").

| Comissões | Figurinhas |
| --- | --- |
| ![Comissões do grupo](docs/screenshots/comissoes.png) | ![Aba de figurinhas](docs/screenshots/figurinhas.png) |

### Chamadas
- Chamadas de voz 1:1 (com toque) e **em grupo**, estilo Discord: a barra da chamada fica fixa e você continua navegando pelas conversas sem sair dela.
- **Compartilhamento de tela** (tela, janela ou aba, com som da aba) numa janela flutuante que dá para arrastar, redimensionar e pôr em tela cheia.
- **Canais só de voz** abertos para todas as contas, mostrando quem está dentro e quem está falando.
- Convite para entrar quando alguém inicia uma chamada no grupo, e notificação push para quem está fora.

![Canal de voz com tela compartilhada](docs/screenshots/chamada-tela.png)

### Personalização, privacidade e notificações
- Temas preto (OLED), grafite e claro; 9 cores de destaque; papéis de parede (incluindo imagem própria com desfoque e escurecimento); tamanho do texto.
- Desfoque automático de mensagens, prévias, nomes/fotos e mídia, revelados ao passar o mouse (`Ctrl+Shift+B`).
- Notificações push (Web Push) mesmo com o app fechado, sons de mensagem e contador no ícone da aba.

![Configurações de personalização](docs/screenshots/configuracoes.png)

### Celular (PWA)
- Instalável no Android (botão "Instalar") e no iPhone (Compartilhar → Adicionar à Tela de Início), com ícone, tela cheia, atalhos e notificações (iOS 16.4+ com o app instalado).
- Layout próprio para celular, com abas embaixo, botão voltar do aparelho e deslizar a mensagem para responder.

| Lista | Conversa |
| --- | --- |
| <img src="docs/screenshots/celular-lista.png" width="280" alt="Lista de conversas no celular"> | <img src="docs/screenshots/celular-conversa.png" width="280" alt="Conversa no celular"> |

### Administração
Painel em `/admin` com login separado para criar contas, trocar senhas, mudar funções, desativar e apagar usuários. As conversas não ficam visíveis para o admin.

| Entrada | Contas |
| --- | --- |
| ![Login do admin](docs/screenshots/admin-login.png) | ![Painel de contas](docs/screenshots/admin.png) |

## Instalação no Ubuntu

```bash
cp .env.example .env
nano .env
chmod +x scripts/install.sh scripts/start.sh
./scripts/install.sh
./scripts/start.sh
```

Antes de usar de verdade, troque `JWT_SECRET` e `ADMIN_PASSWORD` no `.env` e deixe `SEED_DEMO_USERS=false`.

- Chat: `http://localhost:3000`
- Admin: `http://localhost:3000/admin`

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
# Opcionais
# ICE_SERVERS=[{"urls":"turn:turn.exemplo.com:3478","username":"u","credential":"s"}]
# VAPID_PUBLIC_KEY=...
# VAPID_PRIVATE_KEY=...
```

| Variável | Para que serve |
| --- | --- |
| `APP_URL` | Endereço público (use o `https://` do Funnel). Também identifica o servidor nas notificações push. |
| `TRUST_PROXY` | `true` quando estiver atrás do Tailscale Funnel ou de outro proxy. |
| `MAX_UPLOAD_SIZE` | Limite por arquivo em bytes (padrão 2 GB). |
| `SEED_DEMO_USERS` | Cria `usuario1` e `usuario2` (senha `123456`) para teste. |
| `ICE_SERVERS` | Servidores STUN/TURN das chamadas, em JSON. Sem isso usa o STUN público do Google. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Chaves das notificações push. Se ficarem vazias, são geradas na primeira execução em `backend/data/vapid.json` (não vai para o Git). |

## Tailscale Funnel

O Funnel publica o app em HTTPS, o que é necessário para PWA, microfone, compartilhamento de tela e notificações:

```bash
sudo tailscale up
tailscale funnel --bg --https=443 http://127.0.0.1:3000
```

Use `--https=8443` ou `--https=10000` se a porta 443 já estiver ocupada. O projeto também inclui `scripts/funnel.sh` e `systemd/vychat-funnel.service`.

## Chamadas: limites e TURN

As chamadas conectam os participantes direto entre si (WebRTC em malha) e o servidor só faz a sinalização. Funciona bem até umas 6 a 8 pessoas por sala. Em redes muito restritas (algumas corporativas e 4G) a conexão direta pode falhar; nesse caso configure um servidor TURN (por exemplo coturn) em `ICE_SERVERS`. O Funnel não repassa o tráfego de mídia (UDP), então o TURN precisa de portas próprias abertas.

Compartilhar tela só funciona em navegadores de computador; no celular dá para entrar na chamada e assistir.

## Serviço systemd

Copie o projeto para `/opt/chat-empresa` ou ajuste `WorkingDirectory` e `ExecStart` em `systemd/chat-empresa.service`.

```bash
sudo cp systemd/chat-empresa.service /etc/systemd/system/
sudo cp systemd/vychat-funnel.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chat-empresa
sudo systemctl enable --now vychat-funnel
```

## Desenvolvimento

```bash
npm install
npm run install:all
npm run dev
```

O Vite sobe o frontend em modo de desenvolvimento e faz proxy para o backend.

O servidor entrega a pasta `frontend/dist` direto. Depois de `npm run build --prefix frontend`, reinicie o backend junto para frontend e servidor ficarem na mesma versão. As abas abertas recebem o aviso "Há uma versão nova".

## Estrutura

```text
backend/src
  server.js            Express + Socket.IO
  routes/api.js        API do chat (mensagens, grupos, pendências, comissões, figurinhas, canais)
  routes/admin.js      API do painel admin
  socket/index.js      presença, leitura, digitando
  socket/voice.js      salas de voz e sinalização WebRTC
  db/                  SQLite (better-sqlite3) e regras de negócio
  push.js              notificações Web Push
frontend/src
  chat/                telas do chat (lista, conversa, pendências, comissões, chamadas, configurações)
  admin/               painel de administração
  ui/                  componentes (avatar, menus, emojis, zoom)
  lib/                 API, preferências, áudio, voz, push, instalação
```

Backup do banco: use a API de backup do SQLite (copiar só o `.sqlite` deixa de fora o que ainda está no arquivo `-wal`):

```bash
cd backend && node -e "require('better-sqlite3')('data/chat.sqlite').backup('../backup.sqlite')"
```
