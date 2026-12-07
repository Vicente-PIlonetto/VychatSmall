/** Entrada especial "@todos": menciona o grupo inteiro. */
export const EVERYONE = { id: "__everyone", username: "todos", displayName: "Todos do grupo" };

const fold = (value) => String(value).toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** Quem aparece na lista ao digitar "@<query>". */
export function mentionCandidates(members, query, { group }) {
  const pool = group ? [EVERYONE, ...members] : members;
  const needle = fold(query);
  return pool.filter((member) => fold(`${member.username} ${member.displayName}`).includes(needle)).slice(0, 6);
}
