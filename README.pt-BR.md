# VyChat Small

[English](README.md) · **Português**

Chat da equipe auto-hospedado: conversas e grupos em tempo real, **pendências** e **comissões** por grupo, **chamadas de voz em grupo com compartilhamento de tela**, canais só de voz, figurinhas e app instalável no celular (PWA). Tudo roda num único servidor Node.js com SQLite, com painel de administração em `/admin`.

![Conversa em grupo com o painel de pendências](docs/screenshots/conversa-pendencias.jpg)

> As imagens deste README foram geradas com pessoas e conversas fictícias.

## Funcionalidades

### Conversas
- Conversas 1:1 e em grupo em tempo real (Socket.IO), com visual de **vidro** em três intensidades. No máximo, as cores andam atrás do vidro e uma luz segue o mouse.
- Recibo estilo "Visto", online e "visto por último".
- "digitando…" e **"gravando áudio"**: quando alguém grava, aparece um microfone vermelho pulsando na conversa, no cabeçalho e no avatar da lista.
- Responder com citação, reagir com qualquer emoji, editar, encaminhar, fixar mensagens e apagar para mim ou para todos.
- Fotos, vídeos, documentos e mensagens de voz (ouvir antes de enviar, velocidade 1×/1,5×/2×), prévia de links, enquetes, @menções e @todos.
- Mensagens agendadas, mensagens temporárias e convite "Bora jogar?" com horário e vagas.
- **Rascunhos sincronizados**: o que você começa a digitar no computador aparece no celular.
- **"Pra depois"**: marque uma mensagem para ser lembrado em 1 hora, hoje à noite, amanhã cedo ou num horário livre. O lembrete chega por push e fica na tela inicial.

| Tela inicial com "pra depois" | Alguém gravando áudio |
| --- | --- |
| ![Tela inicial](docs/screenshots/inicio.jpg) | ![Indicador de gravação](docs/screenshots/gravando.jpg) |

### Fotos e arquivos
- **Editor antes de enviar**: cortar (com proporções), girar, espelhar, **desenhar**, **escrever** e **borrar** partes da foto (mosaico, que esconde de verdade).
- **Arrastar e soltar** com uma área de vidro que mostra o que vai acontecer; uma foto solta abre direto no editor.
- **Galeria da conversa**: fotos e vídeos em grade por mês, além de abas de arquivos e links, filtro por pessoa e "ir para a mensagem".

| Editor de imagem | Galeria da conversa |
| --- | --- |
| ![Editor com desenho, texto e borrão](docs/screenshots/editor.jpg) | ![Galeria](docs/screenshots/galeria.jpg) |

### Trabalho em grupo
- **Pendências** por conversa: responsável, prazo, notas e situação, separadas em atrasadas, para hoje, próximas e sem prazo. Qualquer mensagem vira pendência pelo menu dela.
- **Comissões** por grupo: lançamentos por pessoa com valor, data e pendente/pago, totais por mês e exportação para CSV.
- Descrição do projeto, admins do grupo, pedidos para entrar e mensagens de sistema.

| Comissões | Figurinhas |
| --- | --- |
| ![Comissões do grupo](docs/screenshots/comissoes.jpg) | ![Aba de figurinhas](docs/screenshots/figurinhas.jpg) |

### Chamadas
- Chamadas de voz 1:1 e **em grupo**: a barra da chamada fica fixa e você continua navegando.
- **Compartilhamento de tela** com som, em janela flutuante, com perfis de qualidade.
- **Canais só de voz**, push-to-talk, volume por pessoa (até 200%) e **soundboard**.

![Canal de voz com tela compartilhada](docs/screenshots/chamada-tela.jpg)

### Personalização e notificações
- Temas escuro, grafite e claro, cores de destaque, papéis de parede, cor e capa de perfil.
- Desfoque de privacidade para mensagens, nomes, fotos e mídia (`Ctrl+Shift+B`).
- Notificações push mesmo com o app fechado.
- **Sons de mensagem**: "Vy" (sino), "Gota" ou "Clássico", ou **envie seu próprio som** (mp3, ogg, wav ou m4a, até 512 KB). O som próprio vale em todos os seus aparelhos.

| Escolha do som | Tema claro |
| --- | --- |
| ![Ajustes de notificação](docs/screenshots/configuracoes.jpg) | ![Tema claro](docs/screenshots/tema-claro.jpg) |

### Celular (PWA)
- Instalável no Android e no iPhone (Compartilhar → Adicionar à Tela de Início), com notificações (iOS 16.4+ com o app instalado).
- Layout próprio para celular, com abas embaixo, botão voltar do aparelho e deslizar para responder.

| Lista | Conversa |
| --- | --- |
| <img src="docs/screenshots/celular-lista.jpg" width="280" alt="Lista de conversas no celular"> | <img src="docs/screenshots/celular-conversa.jpg" width="280" alt="Conversa no celular"> |

### Administração
Painel em `/admin` com login separado: contas, convites, registro de ações e armazenamento. A aba **Uso** mostra mensagens por dia, horários de pico, quem está ativo e o espaço por pessoa. Mostra só contagens: o conteúdo das conversas não aparece para o admin.

![Painel de uso](docs/screenshots/admin-uso.jpg)

| Entrada | Contas |
| --- | --- |
| ![Login do admin](docs/screenshots/admin-login.jpg) | ![Painel de contas](docs/screenshots/admin.jpg) |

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

Testes: `npm test --prefix backend` e `npm test --prefix frontend`.

O servidor entrega a pasta `frontend/dist` direto. Depois de `npm run build --prefix frontend`, reinicie o backend junto para frontend e servidor ficarem na mesma versão. As abas abertas recebem o aviso "Há uma versão nova".

## Estrutura

```text
backend/src
  server.js            Express + Socket.IO, laço de lembretes e agendadas
  routes/api.js        API do chat (mensagens, grupos, pendências, comissões, figurinhas, rascunhos, lembretes)
  routes/admin.js      API do painel admin (contas, convites, armazenamento, uso)
  socket/index.js      presença, leitura, digitando/gravando
  socket/voice.js      salas de voz e sinalização WebRTC
  db/                  SQLite (better-sqlite3) e regras de negócio
  push.js              notificações Web Push
frontend/src
  chat/                telas do chat (lista, conversa, editor, galeria, pendências, chamadas, ajustes)
  admin/               painel de administração (incluindo os gráficos de uso)
  ui/                  componentes (avatar, menus, emojis, zoom)
  lib/                 API, preferências, sons, rascunhos, cálculos do editor, voz, push
```

Backup do banco: use a API de backup do SQLite (copiar só o `.sqlite` deixa de fora o que ainda está no arquivo `-wal`):

```bash
cd backend && node -e "require('better-sqlite3')('data/chat.sqlite').backup('../backup.sqlite')"
```
