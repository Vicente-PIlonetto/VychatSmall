/* Faixa "Agora": quem está em chamada, jogando ou online, nessa ordem. */
const PLAY_WINDOW_MS = 3 * 3600e3;
const RANK = { call: 0, game: 1, online: 2 };

export function nowStrip({ users, meId, online, rooms = {}, games = [], now = Date.now() }) {
  const out = [];
  users.forEach((user) => {
    if (user.id === meId || !online.has(user.id)) return;
    const roomId = Object.keys(rooms).find((id) => rooms[id]?.participants?.some((participant) => participant.user.id === user.id));
    if (roomId) return out.push({ user, kind: "call", roomId, label: "em chamada" });
    const game = games.find((item) => {
      const start = Date.parse(item.startsAt);
      return item.yes?.includes(user.id) && start <= now && now - start < PLAY_WINDOW_MS;
    });
    if (game) return out.push({ user, kind: "game", label: game.title });
    out.push({ user, kind: "online", label: "online" });
  });
  return out.sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.user.displayName.localeCompare(b.user.displayName, "pt-BR"));
}
