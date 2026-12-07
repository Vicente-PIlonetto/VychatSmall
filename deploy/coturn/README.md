# TURN (coturn) do VyChat

Sem TURN, chamadas entre redes móveis/NAT restritivo conectam mas ficam sem áudio/vídeo.

- Roda em Docker: `docker run -d --name vychat-coturn --restart unless-stopped --network host --user $(id -u):$(id -g) -v ~/apps/coturn/turnserver.conf:/etc/coturn/turnserver.conf:ro coturn/coturn:4.6 -c /etc/coturn/turnserver.conf`
- Escuta só em `127.0.0.1:3478`; o Tailscale Funnel encerra o TLS na porta pública 8443:
  `tailscale funnel --bg --tls-terminated-tcp=8443 tcp://127.0.0.1:3478`
- Clientes usam `turns:mineserver.tail226048.ts.net:8443?transport=tcp`; os dois lados ficam no relay e o coturn liga os relays internamente (`allowed-peer-ip` = IP do relay).
- Toda a rede interna é bloqueada (`denied-peer-ip`), para o TURN não virar porta de entrada.
- `.env` do VyChat: `TURN_SECRET` (igual a `static-auth-secret`) e `TURN_URLS`. O servidor gera credenciais temporárias (12 h) por usuário em `GET /api/voice/config`.
- Teste local engana: daqui, o nome resolve para o IP do Tailscale e a 8443 local é do nginx-proxy-manager. Teste pelo IP público do Funnel.
