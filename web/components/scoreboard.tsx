import { Team } from "@/components/common";
import { number, type DeskData, type Match, winner } from "@/lib/data";
import { Fragment } from "react";
type Result = Omit<Match, "maps">;
export function Scoreboard({
  match,
  data,
}: {
  match: Result;
  data: DeskData | null;
}) {
  const win = winner({ ...match, maps: undefined });
  return (
    <div className="scoreboard">
      {[match.team1_name, match.team2_name].map((name, i) => (
        <Fragment key={i}>
          {i === 1 && (
            <div className="board-score" aria-label="Series score">
              <strong data-winner={win === match.team1_name}>
                {number(match.score1) ?? "N/A"}
              </strong>
              <span>:</span>
              <strong data-winner={win === match.team2_name}>
                {number(match.score2) ?? "N/A"}
              </strong>
            </div>
          )}
          <Team name={name} data={data} linked />
        </Fragment>
      ))}
    </div>
  );
}
export function MapResults({
  match,
  maps,
}: {
  match: Result;
  maps: { map_name: string; score1?: number | null; score2?: number | null }[];
}) {
  return (
    <table className="score-table">
      <caption className="sr-only">Recorded maps</caption>
      <thead>
        <tr>
          <th scope="col">{match.team1_name}</th>
          <th scope="col">Map</th>
          <th scope="col">{match.team2_name}</th>
        </tr>
      </thead>
      <tbody>
        {maps.map((m, i) => {
          const a = number(m.score1),
            b = number(m.score2);
          return (
            <tr key={m.map_name + i}>
              <td data-winner={a !== null && b !== null && a > b}>
                {a ?? "N/A"}
              </td>
              <th scope="row">{m.map_name || "Map " + (i + 1)}</th>
              <td data-winner={a !== null && b !== null && b > a}>
                {b ?? "N/A"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
