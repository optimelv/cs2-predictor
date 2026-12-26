import { participantKey } from "./roster";
import major from "../../docs/data/singapore-2026.json";
import { clubKey, type Player } from "./data";
export const majorEvent = major.event;
export const majorDate = major.end_date;
export type EventLine = (typeof major.teams)[keyof typeof major.teams][number];
export function majorSquad(team: string) {
  return (major.teams as Record<string, EventLine[]>)[clubKey(team)] ?? [];
}
const index = new Map<string, EventLine>();
for (const [team, lines] of Object.entries(major.teams)) {
  for (const line of lines)
    index.set(team + "|" + participantKey(team, line.nickname), line);
}
export function eventLine(player: Player) {
  return index.get(
    clubKey(player.team_name || "") +
      "|" +
      participantKey(player.team_name, player.nickname),
  );
}
export const majorMetrics = [
  ["rating", "Rating", 2],
  ["maps", "Maps", 0],
  ["kills", "Kills", 0],
  ["kd", "K/D", 2],
  ["adr", "ADR", 1],
] as const;
