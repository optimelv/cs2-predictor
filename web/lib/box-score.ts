import type { PlayerBox, PlayerLine, Match } from "./desk";
type Sides = keyof PlayerBox;
export const sides: Sides[] = ["team1", "team2"];
export function aggregateBox(
  boxes: (PlayerBox | null)[],
  rounds: number[],
): PlayerBox | undefined {
  if (
    !boxes.length ||
    boxes.length !== rounds.length ||
    rounds.some((r) => !Number.isInteger(r) || r <= 0) ||
    boxes.some((b) => !b)
  )
    return;
  const all = boxes as PlayerBox[];
  const total = rounds.reduce((a, b) => a + b, 0);
  const result: PlayerBox = { team1: [], team2: [] };
  for (const team of sides) {
    const ids = all[0][team].map((p) => p.nickname.toLowerCase());
    if (
      ids.length !== 5 ||
      new Set(ids).size !== 5 ||
      all.some((b) => b[team].length !== ids.length)
    )
      return;
    for (const id of ids) {
      const lines = all.flatMap((b) =>
        b[team].filter((p) => p.nickname.toLowerCase() === id),
      );
      if (
        lines.length !== all.length ||
        all.some(
          (b) =>
            b[team].filter((p) => p.nickname.toLowerCase() === id).length !== 1,
        )
      )
        return;
      const sum = (field: "kills" | "deaths" | "assists") =>
        lines.reduce((n, r) => n + (r[field] ?? 0), 0);
      result[team].push({
        nickname: lines[0].nickname,
        kills: sum("kills"),
        deaths: sum("deaths"),
        assists: lines.every((p) => Number.isFinite(p.assists))
          ? sum("assists")
          : null,
        adr: lines.every((p) => Number.isFinite(p.adr))
          ? Math.round(
              (lines.reduce((n, p, i) => n + p.adr! * rounds[i], 0) / total) *
                10,
            ) / 10
          : null,
      });
    }
  }
  return result;
}
export function lineFor(rows: PlayerLine[] | undefined, nick: string) {
  return rows?.find((p) => p.nickname.toLowerCase() === nick.toLowerCase());
}
export type RosterEntry = NonNullable<
  NonNullable<Match["lineups"]>["team1"]
>[number];
export const playerName = (p: RosterEntry) =>
  typeof p === "string" ? p : p.nickname;
export const diffLabel = (n: number) => (n > 0 ? "+" + n : String(n));
