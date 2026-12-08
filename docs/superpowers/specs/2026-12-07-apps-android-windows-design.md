# Apps Android e Windows — plano

Data: 2026-12-07 · Situação: **planejamento** (nada construído)

## Por quê

O VyChat é usado com amigos. O motivo principal dos apps é **transmitir a tela**, inclusive do celular, o que o PWA não consegue fazer no Android. No Windows, a ideia é ter uma experiência melhor que a do PWA. O iPhone continua com o PWA.

Os dois apps usam o mesmo servidor (`https://mineserver.tail226048.ts.net:10000`) e ninguém passa por loja: o APK e o instalador são distribuídos direto para os amigos.

## Como as chamadas funcionam hoje (o que os apps precisam respeitar)

- WebRTC em malha (cada participante conecta com cada um), com "perfect negotiation" (`frontend/src/lib/voice.js`); a sinalização passa por `voice:signal` no Socket.IO (`backend/src/socket/voice.js`).
- A transmissão de tela usa `getDisplayMedia` e chega aos outros como um stream de vídeo separado (`screenStreamId`).
- `screenShareSupported()` esconde o botão em Android e iPhone.
- Entrar na chamada de outro aparelho **derruba** a sessão anterior ("Você entrou na chamada em outro aparelho").
- Só existe STUN (Google); **não há servidor TURN**.

## Fase 0 — servidor TURN (pré-requisito dos dois apps)

No celular (4G/5G) e em redes com NAT restritivo, WebRTC sem TURN costuma falhar: a chamada conecta, mas fica sem áudio e sem vídeo. Transmitir a tela pelo 4G depende disso.

- Instalar o **coturn** nesta máquina, com credenciais temporárias (HMAC com `static-auth-secret`), geradas por usuário em `GET /api/voice/config`, que já existe e já lê `ICE_SERVERS`.
- Exposição: o Tailscale Funnel só repassa TCP/HTTPS. TURN precisa de UDP 3478 + uma faixa de portas de mídia, ou de TURN sobre TLS na 443/5349. **Decisão pendente:** abrir portas no roteador (melhor qualidade) ou usar só TURN/TLS (funciona com menos configuração, mas com mais latência).
- Teste: chamada entre um celular no 4G e um PC na rede de casa, com `iceTransportPolicy: "relay"` forçado para provar que o TURN funciona.

## Fase 1 — app Windows (Electron)

### Por que Electron
- `desktopCapturer` + `session.setDisplayMediaRequestHandler` permitem escolher a tela ou a janela **com o som do PC** (`audio: "loopback"`, no Windows). O Tauri usa o WebView2, que não captura o áudio do sistema do mesmo jeito.
- O tamanho (~100 MB) não importa para um grupo de amigos.

### O que o app faz
- Abre o site do servidor numa janela própria. A interface continua sendo a do site, então **cada `vite build` atualiza o app na hora**, sem reinstalar.
- **Seletor de tela próprio**: miniaturas das telas e janelas e a opção "transmitir com som do PC". Ligado ao `getDisplayMedia` do site pelo `setDisplayMediaRequestHandler`, sem mudar o `voice.js`.
- **Bandeja do sistema**: fechar a janela só esconde o app; o ícone mostra o número de não lidas.
- **Iniciar com o Windows** (opção, ligada por padrão).
- **Notificações nativas**: o Electron não tem Web Push. Como o app fica rodando na bandeja com o socket conectado, as notificações saem pelo `Notification` do próprio site. O service worker de push é desligado dentro do app, para não duplicar.
- **Atalho global** para mutar e desmutar o microfone durante a chamada (por exemplo `Ctrl+Shift+M`).
- **Atualização do app** (só a casca): `electron-updater` buscando `latest.yml` em `https://…:10000/downloads/windows/`.
- O site detecta o app (`window.vychatDesktop`, exposto por um preload) para esconder o botão "instalar app" e mostrar o seletor de tela próprio.

### Construção e distribuição
- Pasta `desktop/` no repositório; `electron-builder` com instalador NSIS.
- O build roda nesta máquina (Linux). O NSIS precisa do **wine** para gravar o ícone no `.exe` ou, como alternativa, um GitHub Actions em `windows-latest`. **Decisão pendente:** wine local ou Actions.
- Sem assinatura de código: o Windows mostra o aviso do SmartScreen ("Executar assim mesmo"). Aceitável para amigos; um certificado custa caro.
- O instalador fica em `/downloads/windows/`, servido pelo Express, com link na tela de Ajustes.

### Segurança
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. O preload expõe só o necessário (`pickSource`, `setBadge`, `setAutostart`).
- A navegação fica presa à origem do servidor; links externos abrem no navegador.

## Fase 2 — app Android (Capacitor + transmissão de tela nativa)

### O problema
O WebView e o Chrome do Android **não têm `getDisplayMedia`**. Capturar a tela no Android exige a API nativa MediaProjection, rodando num *foreground service* (obrigatório desde o Android 10, com regras mais rígidas no 14+). Não existe plugin pronto e mantido para entregar essa captura ao WebRTC de um WebView.

### Abordagens consideradas
| | Como | Prós | Contras |
|---|---|---|---|
| **A. App híbrido + "par de tela" nativo** (recomendado) | Capacitor abre o site. Ao transmitir, o código nativo (biblioteca WebRTC Android) entra na chamada como um **segundo participante, só de tela**, ligado ao usuário. Áudio, câmera e o resto continuam no WebView. | Reaproveita 100% da interface; só a captura é nativa. | Exige mudança no servidor (participante "acompanhante") e um cliente WebRTC nativo mínimo. |
| B. Quadros nativos → canvas no WebView | MediaProjection → imagens → JS → `canvas.captureStream()` | Nenhuma mudança no servidor | CPU alta, atraso, bateria; qualidade ruim. |
| C. App nativo inteiro (React Native) | Reescrever a interface | Tudo nativo | Reescrever o app inteiro; dois códigos para manter. |

**Recomendação: A.**

### Mudanças no servidor (A)
- `voice:join` aceita `{ companionOf: <socketId> }`. Um socket acompanhante do **mesmo usuário** entra na sala **sem derrubar** a sessão principal, aparece no estado como `screenOf` do participante principal e sai junto com ele.
- Os outros clientes tratam o vídeo do acompanhante como a tela daquele usuário (no `voice.js`, `peer.screen` passa a vir do acompanhante). O acompanhante não recebe mídia, só envia.
- Autenticação: o nativo usa o mesmo token JWT do WebView (repassado pela ponte do Capacitor).

### O app
- **Capacitor** apontando `server.url` para o site (a interface também atualiza sozinha).
- Plugin próprio `ScreenShare` (Kotlin):
  - `start()`: pede a permissão do MediaProjection, inicia o foreground service com a notificação "Transmitindo a tela", conecta um socket próprio, entra como acompanhante e envia a tela (720p/15 fps por padrão; 1080p como opção).
  - `stop()` e o botão "Parar" na notificação.
  - Som do celular: `AudioPlaybackCapture` (Android 10+) captura o áudio de apps que permitem (jogos e vídeos costumam permitir; alguns apps bloqueiam).
- `screenShareSupported()` passa a devolver `true` quando `window.Capacitor?.isNativePlatform()`; o botão chama o plugin em vez do `getDisplayMedia`.
- **Notificações com o app fechado:** o WebView não tem Web Push.
  - Opção 1 (recomendada): **Firebase Cloud Messaging**. É gratuito; o servidor manda por FCM para os tokens do app e continua com Web Push para PWA e navegador.
  - Opção 2: **UnifiedPush/ntfy**, auto-hospedado e sem Google, mas cada amigo precisa instalar o app do ntfy.
  - **Decisão pendente:** FCM ou ntfy.
- Chamada recebida com o app fechado: notificação de alta prioridade com "Atender" e "Recusar" (sem tela cheia de chamada no começo).

### Construção e distribuição
- Pasta `android/` (gerada pelo Capacitor). O build precisa de JDK 17 + Android SDK nesta máquina (ou GitHub Actions).
- APK assinado com uma chave própria (guardada fora do repositório e com backup: **sem ela não dá para atualizar o app**).
- O APK fica em `/downloads/android/`; o app compara a versão com `/api/version` e oferece a atualização. Os amigos precisam permitir "instalar apps desconhecidos".
- Versão mínima: Android 10 (por causa do MediaProjection com áudio e das regras de foreground service).

## iPhone
Continua com o PWA. Lembrete: no iOS o push só funciona com o PWA **instalado na tela de início** (iOS 16.4+), e o iPhone não transmite a tela pelo navegador. Vale um aviso na tela de instalação.

## Ordem e tamanho
| Fase | Entrega | Tamanho |
|---|---|---|
| 0 | TURN funcionando no 4G | pequeno (1 sessão) + decisão de rede |
| 1 | App Windows com tela + som do PC, bandeja e atualização | médio |
| 2a | Servidor: participante acompanhante + `voice.js` | médio |
| 2b | App Android: casca Capacitor, push, atualização | médio |
| 2c | Plugin nativo de transmissão de tela | grande (a parte mais arriscada) |

Sugestão: 0 → 1 → 2a → 2c → 2b. O 2c vem antes do 2b porque é o motivo do app. Um protótipo descartável do 2c valida cedo se a captura + WebRTC nativo funciona nos celulares dos amigos.

Cada fase ganha um plano de implementação detalhado (com testes) quando começar.

## Decisões pendentes
1. **Rede do TURN:** abrir portas UDP no roteador, ou só TURN/TLS?
2. **Build do Windows:** wine nesta máquina ou GitHub Actions?
3. **Push no Android:** Firebase (FCM) ou ntfy?
4. **Celulares-alvo:** quais modelos e versões de Android os amigos usam (define os testes da fase 2c).

## Fora do escopo
- Lojas (Play Store, Microsoft Store, App Store).
- App nativo para iPhone.
- Servidor de mídia (SFU). A malha atual aguenta grupos pequenos; com mais de ~5 pessoas transmitindo, rever.
