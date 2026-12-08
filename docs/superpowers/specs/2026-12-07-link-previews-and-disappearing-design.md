# Prévia de links e mensagens temporárias — desenho

Data: 2026-12-07

## Por quê

- **Mensagens temporárias:** dois usos ao mesmo tempo: mandar coisa sensível (senhas, chave Pix, dados de cliente) e evitar que as conversas acumulem coisa velha. Por isso a exclusão tem que ser real (nada sobra no servidor) e os prazos vão do curto ao longo.
- **Prévia de links:** o usuário vê do que se trata o link sem precisar abrir.

## Mensagens temporárias

### Comportamento
- Prazos por conversa: desligado, 1 h, 24 h, 7 dias, 90 dias.
- **Quem muda:** em grupo, só admin (`conversation_members.role = 'admin'`); em conversa direta, qualquer um dos dois.
- Vale para mensagens enviadas depois de ligar. Cada mensagem guarda o próprio `expires_at`; mudar o prazo não mexe nas que já foram enviadas.
- A mudança de prazo gera uma linha de sistema na conversa ("Fulano ativou mensagens temporárias: 24 horas") e um aviso por socket para todos os membros.
- Ao vencer, apaga: mensagem, anexos (linhas e arquivos no disco), prévia de link, `message_edits`, reações, menções, `pinned_messages`, opções e votos de enquete e `message_hidden`. Em `tasks.source_message_id` vira NULL (a tarefa continua). Respostas que citam a mensagem mostram "Mensagem indisponível" (fluxo de citação já existente).
- **Encaminhar** uma mensagem temporária é bloqueado (servidor recusa, botão some).
- **Push** de conversa com mensagens temporárias vai sem o texto: "Nova mensagem".
- **Mensagens agendadas** numa conversa temporária recebem `expires_at` no momento em que são realmente enviadas.

### Como
- Migração: `conversations.disappearing_seconds INTEGER` (NULL = desligado) e `messages.expires_at TEXT` com índice.
- `createMessage` preenche `expires_at = now + disappearing_seconds` quando a conversa tem prazo.
- Rotina a cada 60 s (junto do `setInterval` existente em `server.js`): pega as mensagens vencidas e apaga tudo numa transação; depois do commit remove os arquivos e emite `message:expired` `{conversationId, ids}` para a sala da conversa.
- Todas as consultas de leitura (lista de mensagens, busca, biblioteca de mídia, fixadas, prévias da lista de conversas, `/files/:id`) filtram `expires_at IS NULL OR expires_at > now`, para nada aparecer entre uma limpeza e outra.
- Rota `PATCH /conversations/:id/disappearing` `{seconds}`; aceita só os valores da lista.
- Front: seletor no painel de informações da conversa (desabilitado para quem não é admin em grupo), ícone de relógio no cabeçalho e nas bolhas temporárias, remoção ao vivo ao receber `message:expired`.

## Prévia de links (opção A: buscar depois de enviar)

### Comportamento
- Só o primeiro link `http(s)` de uma mensagem de texto. Sem prévia para figurinhas e anexos.
- A mensagem sai na hora; o cartão (imagem, título, descrição, domínio) aparece quando a busca termina e é atualizado por socket.
- Falha, tempo esgotado ou página sem metadados: a mensagem fica sem cartão, sem erro visível.
- Respeita o desfoque de privacidade: o cartão entra em "mídia" (imagem) e "mensagens" (texto).

### Como
- Coluna `messages.link_preview TEXT` (JSON) e tabela de cache `link_preview_cache(url PRIMARY KEY, data, fetched_at)` com validade de 24 h. Falhas também ficam em cache, por 1 h.
- **Buscador seguro** (`backend/src/linkPreview.js`):
  - resolve o DNS e recusa qualquer endereço privado, loopback, link-local, CGNAT/Tailscale (100.64.0.0/10), multicast ou IPv6 ULA; conecta no IP já validado (sem DNS rebinding); refaz a validação em cada redirecionamento (máx. 3);
  - só as portas 80 e 443; timeout total de 5 s; lê no máximo 1 MB; só aceita `text/html`;
  - lê `og:title`, `og:description`, `og:image`, `og:site_name`, com `<title>` e `meta description` como alternativa; textos cortados (título 200, descrição 300).
- **Imagem:** não é carregada direto do site (vazaria o IP de quem vê). O servidor baixa a imagem com as mesmas regras (máx. 2 MB, `image/*`) e guarda em `uploads/previews/`; o cartão usa essa cópia. Os arquivos são apagados junto da mensagem temporária e quando nenhuma mensagem os usa mais.
- Depois de criar a mensagem: a busca roda em segundo plano, grava `link_preview` e emite `message:updated`. Se a mensagem for editada e o link mudar, a busca roda de novo; se o link sair, a prévia é removida.
- Mensagem temporária vencida apaga a prévia junto.

## Fora do escopo
- Remover a prévia de uma mensagem enviada (fica para depois, se fizer falta).
- Prévia enquanto digita (opção B, descartada).
- Apagar mensagens de backups já feitos (os backups ficam guardados por 14 dias).

## Testes
- Servidor de teste na porta 3100 com cópia do banco.
- Buscador: testes de unidade para o bloqueio de IPs (127.0.0.1, 10/8, 192.168/16, 100.64/10, ::1, fd00::/8, redirecionamento para endereço interno).
- Temporárias: prazo de teste curto, conferindo que a mensagem, os anexos no disco e as linhas relacionadas somem; testar a permissão de admin.
- No ar: build e reinício juntos.
