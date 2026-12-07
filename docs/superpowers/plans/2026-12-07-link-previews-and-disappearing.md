# Prévia de links e mensagens temporárias — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** conversas com prazo de mensagens temporárias (exclusão real) e cartões de prévia para o primeiro link de cada mensagem.

**Architecture:** cada mensagem guarda `expires_at`; uma varredura de 60 s em `server.js` apaga as vencidas com cascata do SQLite e remove os arquivos; as consultas filtram o que já venceu. A prévia é buscada em segundo plano depois do envio por um buscador que bloqueia endereços internos, grava em `messages.link_preview` e é emitida por `message:updated`.

**Tech Stack:** Node 22 (ESM), Express 4, better-sqlite3, Socket.IO, React/Vite. Testes com `node:test` (sem dependência nova).

**Spec:** `docs/superpowers/specs/2026-12-07-link-previews-and-disappearing-design.md`

## Global Constraints

- Prazos aceitos (segundos): `null` (desligado), `3600`, `86400`, `604800`, `7776000`. Qualquer outro valor → 400.
- Em grupo, só `conversation_members.role = 'admin'` muda o prazo; em conversa direta, qualquer membro.
- Horários sempre em ISO UTC com milissegundos (`new Date().toISOString()`); em SQL, "agora" = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`.
- Buscador: só `http:`/`https:`, portas 80/443, máx. 3 redirecionamentos, 5 s no total, HTML ≤ 1 MB, só `text/html`; imagem ≤ 2 MB, só `image/(png|jpeg|gif|webp|avif)`; título ≤ 200, descrição ≤ 300 caracteres.
- IPs bloqueados: 0.0.0.0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.168/16, 224/4, 240/4, ::, ::1, fc00::/7, fe80::/10, ::ffff:(qualquer um dos IPv4 acima).
- Cache de metadados: sucesso 24 h, falha 1 h. **Mensagens de conversa temporária nunca leem nem gravam no cache.**
- Imagem da prévia sempre por mensagem: `uploads/previews/<messageId>.<ext>`.
- Commits só com `git -c user.name="Vicente-Pilonetto" -c user.email="vicente.pilonetto@estudantes.ifc.edu.br"`, sem linhas de coautoria.
- Testes nunca usam `backend/data/chat.sqlite`: cada arquivo de teste define `process.env.DATABASE_FILE` e `UPLOAD_DIR` apontando para uma pasta temporária **antes** do `import` dinâmico dos módulos.

## Review Focus

1. **Resposta a uma mensagem que venceu:** a resposta continua, com a citação "Mensagem indisponível", e a varredura não falha por causa da FK `reply_to_message_id` (teste na Task 2).
2. **Desligar o prazo depois:** mensagens já enviadas continuam vencendo no próprio `expires_at` (teste na Task 2).
3. **Redirecionamento de um site público para `http://127.0.0.1`** ou um hostname que resolve para IP interno: recusado (teste na Task 4).
4. **Mensagem editada ou apagada para todos enquanto a prévia ainda está sendo buscada:** a busca que termina depois não ressuscita uma prévia velha (teste na Task 5).
5. **Arquivo de mensagem temporária baixado pelo link `/api/files/:id` depois de vencer, antes da varredura:** 404 (teste na Task 2).

---

### Task 1: Migração e prazo por conversa

**Files:**
- Modify: `backend/src/db/database.js` (bloco de `addColumn` ~l.134; `messagePublic` ~l.331)
- Create: `backend/src/db/disappearing.js`
- Modify: `backend/src/db/repository.js` (`createMessage` l.565, `getConversation` l.317, `listConversationsForUser` l.172)
- Modify: `backend/src/routes/api.js` (nova rota; push em ~l.640 e ~l.654)
- Create: `backend/test/helpers.js`, `backend/test/disappearing.test.js`
- Modify: `backend/package.json` (`"test": "node --test test/"`)

**Interfaces:**
- Produces: colunas `conversations.disappearing_seconds INTEGER`, `messages.expires_at TEXT`, `messages.reply_expired INTEGER NOT NULL DEFAULT 0`, `messages.link_preview TEXT`; índice `idx_messages_expires ON messages(expires_at) WHERE expires_at IS NOT NULL`.
- Produces: `DISAPPEARING_OPTIONS: number[]`, `setDisappearing(conversationId: string, userId: string, seconds: number|null): {error?: string, status?: number, conversation?: object, systemMessage?: object}` em `db/disappearing.js`.
- Produces: `messagePublic` passa a devolver `expiresAt: string|null` e `linkPreview: object|null`; `getConversation`/`listConversationsForUser` devolvem `disappearingSeconds: number|null`.
- Produces: `test/helpers.js` exporta `async function setupTestEnv(): Promise<{dir: string}>`, que cria uma pasta temporária e define `DATABASE_FILE`, `UPLOAD_DIR`, `JWT_SECRET`, `SEED_DEMO_USERS=false`.

- [ ] **Step 1: Write the failing tests** em `backend/test/disappearing.test.js`:
  - `setDisappearing rejeita valor fora da lista` → `setDisappearing(g, admin, 120).error` existe.
  - `membro comum de grupo não muda o prazo` → `.status === 403`.
  - `admin de grupo muda o prazo e gera linha de sistema` → `getConversation(g, admin).disappearingSeconds === 86400`; `systemMessage.content` contém `"24 horas"`.
  - `em conversa direta qualquer membro muda` → ok para o não criador.
  - `createMessage preenche expires_at` → com prazo 3600: `Date.parse(m.expiresAt) - Date.parse(m.createdAt) === 3600000`; com prazo desligado: `m.expiresAt === null`.
  - `mudar o prazo não altera mensagens antigas` → mensagem enviada com 3600, prazo trocado para `null`, `getMessage(id).expiresAt` continua igual.
- [ ] **Step 2: Run** `cd backend && npm test` → FAIL (módulo `disappearing.js` inexistente).
- [ ] **Step 3: Implement.** Migração com `addColumn` + `CREATE INDEX IF NOT EXISTS`. `createMessage` lê `disappearing_seconds` da conversa dentro da transação e grava `expires_at`. Texto da linha de sistema: `"<nome> ativou mensagens temporárias: <rótulo>"` / `"<nome> desativou mensagens temporárias"`, com rótulos `1 hora`, `24 horas`, `7 dias`, `90 dias` (usar `addSystemMessage`). Rota `PATCH /conversations/:id/disappearing` `{seconds}` → emite `message:new` com a linha de sistema e `conversation:changed` para cada membro (mesmo padrão da l.435). Push das l.640/654: se `conversation.disappearingSeconds`, `body: "Nova mensagem"`.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `"Adiciona prazo de mensagens temporárias por conversa"`.

### Task 2: Varredura e filtro de mensagens vencidas

**Files:**
- Modify: `backend/src/db/disappearing.js`
- Modify: `backend/src/db/repository.js` (`VISIBLE_TO_MEMBER` l.26, `messageSummary` l.132, `getAttachment`), `backend/src/db/work.js` (`VISIBLE` l.10), `backend/src/db/database.js` (`messagePublic`: `reply_expired`)
- Modify: `backend/src/db/work.js` `forwardMessage` (recusa `expires_at` não nulo)
- Modify: `backend/src/db/extras.js` `dueScheduled` (sem mudança de código: herda o `expires_at` de `createMessage`; só o teste)
- Modify: `backend/src/server.js` (novo `setInterval` de 60 s)
- Test: `backend/test/disappearing.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces: `NOT_EXPIRED: string` (fragmento SQL `(m.expires_at IS NULL OR m.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))`) exportado de `db/disappearing.js` e usado em `VISIBLE_TO_MEMBER`, `VISIBLE` e em `getAttachment` (`AND` na consulta).
- Produces: `sweepExpired(now?: string): Array<{conversationId: string, ids: string[]}>`. Numa transação: lê os vencidos e os caminhos dos anexos; `UPDATE messages SET reply_to_message_id = NULL, reply_expired = 1 WHERE reply_to_message_id IN (vencidos)`; `UPDATE tasks SET source_message_id = NULL WHERE source_message_id IN (...)`; `DELETE FROM messages WHERE id IN (...)` (a cascata cuida de anexos, edições, ocultas, reações, menções, fixadas e enquete). Depois do commit, apaga os arquivos dos anexos e `uploads/previews/<id>.*`. Processa no máximo 500 por chamada.
- Produces: evento de socket `message:expired` `{conversationId, ids}` emitido em `server.js` para a sala da conversa.

- [ ] **Step 1: Write the failing tests:**
  - `varredura apaga mensagem, anexo no disco e linhas dependentes` → mensagem com `expires_at` no passado, um anexo (arquivo real na pasta temporária), uma reação, uma fixação e uma edição; depois de `sweepExpired()`: `getMessage(id) === null`, o arquivo não existe, `SELECT COUNT(*)` = 0 em `attachments`, `message_reactions`, `pinned_messages` e `message_edits` para esse id.
  - `resposta a mensagem vencida fica com citação indisponível` → resposta sem prazo a uma mensagem vencida; depois da varredura, `getMessage(resposta).replyTo` deep-equals `{ id: null, missing: true }`.
  - `tarefa criada da mensagem sobrevive sem vínculo` → `source_message_id` vira null e a tarefa existe.
  - `vencida some antes da varredura` → com `expires_at` no passado e sem varredura: não aparece em `listMessages`, `searchMessages`, `listPinnedMessages`, e `getAttachment(attId) === undefined`.
  - `encaminhar temporária é recusado` → `forwardMessage(...) === null`.
  - `mensagem agendada herda o prazo ao ser enviada` → conversa com 3600, `scheduleMessage` com `sendAt` no passado, `dueScheduled()[0].expiresAt` não nulo.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** conforme as Interfaces. A última mensagem mostrada na lista de conversas (`listConversationsForUser` / `messageSummary`) também ignora as vencidas; incluir isso no teste `vencida some antes da varredura`. Em `messagePublic`, quando `!reply && row.reply_expired` → `replyTo: { id: null, missing: true }`. Na rota de encaminhar, a mensagem de erro fica como está.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `"Apaga mensagens temporárias vencidas e esconde as que já venceram"`.

### Task 3: Tela das mensagens temporárias

**Files:**
- Modify: `frontend/src/chat/InfoPanel.jsx` (`DetailsPanel`, l.70)
- Modify: `frontend/src/chat/ChatApp.jsx` (handlers de socket ~l.278-290)
- Modify: `frontend/src/chat/ChatView.jsx` (cabeçalho ~l.314), `frontend/src/chat/Message.jsx` (bolha ~l.183, ação de encaminhar)
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: `PATCH /api/conversations/:id/disappearing {seconds}`; `conversation.disappearingSeconds`; `message.expiresAt`; evento `message:expired {conversationId, ids}`.

- [ ] **Step 1: Implement** o seletor "Mensagens temporárias" no `DetailsPanel` com as opções `Desligadas`, `1 hora`, `24 horas`, `7 dias`, `90 dias`; desabilitado com a dica "Só admins do grupo podem mudar" quando `entry.type === 'group' && entry.myRole !== 'admin'`. Ícone `Timer` (lucide) ao lado do nome no cabeçalho quando há prazo, e pequeno na linha de hora da bolha quando `message.expiresAt`. Ação de encaminhar escondida quando `message.expiresAt`. `message:expired` remove os `ids` da lista da conversa aberta, do mesmo jeito que o `message:hidden` atual.
- [ ] **Step 2: Verify** com `npx vite build --outDir <scratchpad>/dist-test` (não em `dist`) → build ok; servidor de teste na porta 3100 com cópia do banco + o build de teste; no navegador headless: ligar 1 hora num grupo como admin; o seletor fica desabilitado para um membro comum; uma mensagem com `expires_at` ajustado manualmente para o passado some sozinha em até 60 s, sem recarregar.
- [ ] **Step 3: Commit** `"Tela de mensagens temporárias"`.

### Task 4: Buscador seguro de prévias

**Files:**
- Create: `backend/src/linkPreview.js`
- Test: `backend/test/linkPreview.test.js`

**Interfaces:**
- Produces: `isBlockedAddress(ip: string): boolean`.
- Produces: `extractFirstUrl(text: string): string|null` (primeiro `https?://…` com host, sem pontuação final `.,;:!?)]`).
- Produces: `parseMeta(html: string, baseUrl: string): {title, description, imageUrl, siteName}|null` (`null` se não tiver título nem descrição; `imageUrl` resolvido contra `baseUrl` e só `http(s)`).
- Produces: `async fetchPreview(url: string, {lookup?}): Promise<{url, title, description, siteName, domain, imageUrl}|null>`. Usa `node:http`/`node:https` com a opção `lookup` customizada, que resolve via `dns.lookup(..., {all:true})` e **falha se qualquer endereço for bloqueado**; assim a conexão usa exatamente o IP validado. Segue redirecionamentos manualmente (máx. 3), revalidando cada um. Nunca lança erro: devolve `null`.
- Produces: `async downloadImage(url: string, destBase: string, {lookup?}): Promise<string|null>`, que grava em `destBase + ext` e devolve o caminho; mesmas regras, limite de 2 MB.

- [ ] **Step 1: Write the failing tests:**
  - `bloqueia endereços internos` → `true` para `127.0.0.1`, `10.1.2.3`, `172.20.0.1`, `192.168.0.10`, `100.100.1.1`, `169.254.169.254`, `0.0.0.0`, `::1`, `fd12::1`, `fe80::1`, `::ffff:127.0.0.1`; `false` para `8.8.8.8`, `1.1.1.1`, `2606:4700::1111`.
  - `extractFirstUrl` → `"veja https://exemplo.com/a?b=1."` → `"https://exemplo.com/a?b=1"`; `"sem link"` → `null`; `"ftp://x"` → `null`.
  - `parseMeta lê og e cai para title` → HTML com `og:title`/`og:image` relativo resolve a imagem contra a base; HTML só com `<title>` e `meta description` também funciona; título de 500 caracteres é cortado em 200.
  - `recusa host que resolve para IP interno` → `fetchPreview("http://interno.test/", { lookup: fake → "127.0.0.1" }) === null`.
  - `recusa redirecionamento para endereço interno` → servidor HTTP de teste em 127.0.0.1 que responde 302 para `http://127.0.0.1:<porta>/secreto`, com um `lookup` falso que diz que o primeiro host é `93.184.216.34` mas conecta no servidor de teste (injetar `connectHost` só nos testes) → `null`, e `/secreto` nunca é acessado.
  - `respeita o limite de 1 MB e o content-type` → resposta `application/json` → `null`; HTML de 2 MB sem `</head>` → `null` sem estourar a memória.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** conforme as Interfaces (`AbortController` para os 5 s; `User-Agent: VyChatPreview/1.0`).
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `"Buscador seguro de prévias de link"`.

### Task 5: Prévia nas mensagens (backend)

**Files:**
- Create: `backend/src/db/linkPreviews.js` (tabela de cache + gravação)
- Modify: `backend/src/routes/api.js` (depois de criar a mensagem ~l.637; depois de editar; "apagar para todos"; nova rota de imagem)
- Modify: `backend/src/db/repository.js` `deleteMessage` (limpa `link_preview` e remove o arquivo da imagem)
- Modify: `backend/src/server.js` (mensagens agendadas também ganham prévia)
- Test: `backend/test/linkPreviewFlow.test.js`

**Interfaces:**
- Consumes: Task 4 (`extractFirstUrl`, `fetchPreview`, `downloadImage`); Task 2 (`NOT_EXPIRED`).
- Produces: tabela `link_preview_cache(url TEXT PRIMARY KEY, data TEXT, ok INTEGER, fetched_at TEXT)`.
- Produces: `async attachPreview(messageId: string, {fetcher?}): Promise<object|null>`. Lê a mensagem; se não for texto, estiver apagada ou não tiver URL → `null`. Usa o cache só quando a conversa não tem prazo. Baixa a imagem para `uploads/previews/<messageId>`. **Antes de gravar, relê a mensagem e só grava se ela ainda existir, não estiver apagada e `extractFirstUrl(content)` ainda for a mesma URL.** Devolve `getMessage(id)` atualizado ou `null`.
- Produces: `GET /api/messages/:id/preview-image` (`authenticate`, membro da conversa, não vencida) → envia o arquivo; 404 caso contrário. `linkPreview.imageUrl` em `messagePublic` aponta para essa rota (o front acrescenta `?token=`).
- Produces: `sweepOrphanPreviews(): number`, que remove arquivos de `uploads/previews/` cujo `<messageId>` não existe mais ou está com `link_preview` NULL (cobre a exclusão de grupo e de usuário). É chamado no mesmo `setInterval` de 60 s da Task 2. Teste: `imagem órfã é removida` → arquivo `previews/<uuid-inexistente>.png` some depois da chamada.
- Fluxo da rota: depois de `res.status(201)`, `attachPreview(message.id).then((updated) => updated && io.to(convId).emit("message:updated", updated)).catch(() => {})`. Na edição: se a URL mudou, limpar `link_preview` e chamar de novo; se a URL sumiu, só limpar.

- [ ] **Step 1: Write the failing tests** (fetcher falso injetado, sem rede):
  - `grava prévia e usa cache em conversa normal` → duas mensagens com o mesmo link: o fetcher é chamado 1 vez; as duas têm `linkPreview.title`.
  - `conversa temporária não usa nem grava cache` → fetcher chamado a cada vez; `SELECT COUNT(*) FROM link_preview_cache WHERE url = ?` = 0.
  - `edição durante a busca não ressuscita prévia velha` → fetcher que resolve só depois de `editMessage` trocar o texto para sem link: `attachPreview` devolve `null` e `link_preview` continua NULL.
  - `apagar para todos remove a prévia e a imagem` → depois de `deleteMessage(scope all)`, `link_preview` NULL e o arquivo `previews/<id>.*` não existe.
  - `varredura apaga a imagem da prévia` → mensagem temporária vencida com prévia: o arquivo some depois de `sweepExpired()`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** conforme as Interfaces.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `"Prévia de links nas mensagens"`.

### Task 6: Cartão de prévia (frontend) e publicação

**Files:**
- Modify: `frontend/src/chat/Message.jsx` (abaixo de `.text`), `frontend/src/styles.css` (cartão + regras de desfoque l.~1023)

**Interfaces:**
- Consumes: `message.linkPreview = {url, title, description, siteName, domain, imageUrl|null}`.

- [ ] **Step 1: Implement** `<a className="link-card" href={url} target="_blank" rel="noopener noreferrer">` com a imagem (`imageUrl + "?token="`, `loading="lazy"`), o título (2 linhas), a descrição (2 linhas) e o domínio. Desfoque: `.link-card img` entra nas regras de `data-blur-media` e de revelar ao passar o mouse; `.link-card .lc-text` entra nas de `data-blur-messages`.
- [ ] **Step 2: Verify** com build no scratchpad + servidor na 3100: mandar um link público de verdade e ver o cartão aparecer sozinho; mandar `http://127.0.0.1:3000` e conferir que nenhum cartão aparece; medir `getComputedStyle(...).filter === "blur(7px)"` na imagem com o desfoque de mídia ligado (mesma técnica usada na correção das figurinhas).
- [ ] **Step 3: Publish:** `npm test` (backend) → PASS; `npm run build` na raiz + `systemctl --user restart vychat` **juntos**; conferir `https://mineserver.tail226048.ts.net:10000/` → 200 e `journalctl --user -u vychat -n 20` sem erro.
- [ ] **Step 4: Commit** `"Cartão de prévia de links"`.
