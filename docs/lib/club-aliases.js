// Exact organization aliases only. Never collapse Academy or other roster suffixes.
export const clubAliases = new Map([
  ["navi", "natus vincere"],
  ["9z team", "9z"],
  ["lynn vision gaming", "lynn vision"],
  ["nemiga gaming", "nemiga"],
  ["fut esports", "fut"],
  ["nip", "ninjas in pyjamas"],
  ["team spirit", "spirit"],
  ["team vitality", "vitality"],
  ["team falcons", "falcons"],
  ["g2 esports", "g2"],
  ["aurora gaming", "aurora"],
  ["betboom team", "betboom"],
  ["bb team", "betboom"],
  ["faze clan", "faze"],
  ["team liquid", "liquid"],
  ["themongolz", "the mongolz"],
  ["sinners esports", "sinners"],
  ["pvision", "parivision"],
  ["luminosity gaming", "luminosity"],
  ["1win team", "1win"],
  // Singapore Major competition names. Keep the actual names on scorecards.
  // https://pley.gg/cs2/bc-game-become-gosh-and-1win-the-one-for-the-singapore-major/
  ["the one", "1win"],
  ["gosh", "bc game"],
  ["bc game esports", "bc game"],
  ["dendele cs", "dendele"],
  ["pain gaming", "pain"],
  ["imperial esports", "imperial"],
]);
export function organization(value) {
  const key = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return clubAliases.get(key) ?? key;
}
