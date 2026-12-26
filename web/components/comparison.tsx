import { ArrowLeftRight, Plus, Replace, X } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Portrait } from "@/components/portrait";
import { eventLine, majorDate, majorEvent, majorMetrics } from "@/lib/major";
import { dateLabel, number, type Player } from "@/lib/data";
import { comparePlayerProfiles } from "../../docs/lib/player-compare.js";

export const stat = (n: unknown, digits = 0) =>
  number(n) === null
    ? "N/A"
    : new Intl.NumberFormat("en-GB", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(Number(n));
export function asOf(date?: string | null) {
  return date && Number.isFinite(Date.parse(date))
    ? dateLabel(date)
    : "Not dated";
}
const lastSeries = (p: Player) =>
  p.form_timeline
    ?.map((m) => m.date)
    .filter((date) => Number.isFinite(Date.parse(date)) && !!date)
    .sort()
    .at(-1);
type Row = {
  dates?: [string | undefined, string | undefined];
  label: string;
  left: number | null;
  right: number | null;
  digits: number;
  sample?: [number | null, number | null];
};
function Matrix({
  players,
  rows,
  scale = false,
  caption,
}: {
  players: Player[];
  rows: Row[];
  scale?: boolean;
  caption: string;
}) {
  return (
    <table className="compare-matrix">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col />
        <col className="metric-name" />
        <col />
      </colgroup>
      <thead className="sr-only">
        <tr>
          <th scope="col">{players[0].nickname}</th>
          <th scope="col">Metric</th>
          <th scope="col">{players[1].nickname}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, left, right, digits, sample, dates }) => {
          const cell = (value: number | null, i: 0 | 1) => {
            const count = sample?.[i];
            return (
              <td data-empty={value === null}>
                <strong>{stat(value, digits)}</strong>
                {count != null && (
                  <small>
                    {stat(count)} {count === 1 ? "map" : "maps"}
                  </small>
                )}
                {dates && (value !== null || count != null) && (
                  <small>{asOf(dates[i])}</small>
                )}
                {scale && value !== null && (
                  <span className="compare-meter" aria-hidden="true">
                    <i
                      style={{ width: Math.max(0, Math.min(100, value)) + "%" }}
                    />
                  </span>
                )}
              </td>
            );
          };
          return (
            <tr key={label}>
              {cell(left, 0)}
              <th scope="row">{label}</th>
              {cell(right, 1)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export function Comparison({
  players,
  tournamentOnly,
  onChange,
  onPick,
  editing,
}: {
  players: Player[];
  tournamentOnly?: boolean;
  onChange: (ids: string[]) => void;
  onPick: (i: number) => void;
  editing: number | null;
}) {
  const ids = players.map((p) => p.player_id);
  const [a, b] = players.map(eventLine);
  const read =
    players.length === 2 ? comparePlayerProfiles(players[0], players[1]) : null;
  const tournamentMatrix =
    a && b ? (
      <>
        <Matrix
          players={players}
          caption={majorEvent}
          rows={majorMetrics.map(([key, label, digits]) => ({
            label,
            left: a[key],
            right: b[key],
            digits,
          }))}
        />
        <p className="compare-note">
          {majorEvent} through {dateLabel(majorDate)}. Both players are shown
          for this tournament only.
        </p>
      </>
    ) : null;
  const dateNotes = (traits = false) => (
    <div className="compare-dates">
      {asOf(
        traits ? players[0].traits_through_date : players[0].stats_through_date,
      )}
      <span>{traits ? "Traits through" : "Stats through"}</span>
      {asOf(
        traits ? players[1].traits_through_date : players[1].stats_through_date,
      )}
    </div>
  );
  return (
    <section className="comparison" aria-label="Player comparison">
      <div className="comparison-head">
        {[0, 1].map((i) => {
          const p = players[i];
          return p ? (
            <div
              key={p.player_id}
              className="duel-player"
              data-editing={editing === i}
            >
              <Portrait player={p} />
              <Link
                to={
                  "/players/" +
                  encodeURIComponent(p.player_id) +
                  (tournamentOnly
                    ? "?sample=singapore&compare="
                    : "?compare=") +
                  encodeURIComponent(ids.join(","))
                }
              >
                {p.nickname}
              </Link>
              <span>{p.team_name || "Team unknown"}</span>
              <div className="duel-controls">
                {read && (
                  <Button
                    variant="ghost"
                    aria-label={"Change " + p.nickname}
                    onClick={() => onPick(i)}
                  >
                    <Replace />
                    <span>Change</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Remove " + p.nickname + " from comparison"}
                  onClick={() =>
                    onChange(ids.filter((id) => id !== p.player_id))
                  }
                >
                  <X />
                </Button>
              </div>
            </div>
          ) : (
            <button key="empty" className="duel-add" onClick={() => onPick(i)}>
              <Plus />
              Add player
            </button>
          );
        })}
        {read ? (
          <Button
            className="duel-centre"
            variant="outline"
            aria-label="Swap players"
            onClick={() => onChange([...ids].reverse())}
          >
            <ArrowLeftRight />
          </Button>
        ) : (
          <span className="duel-centre">VS</span>
        )}
      </div>
      {read && editing === null && tournamentOnly && tournamentMatrix}
      {read && editing === null && !tournamentOnly && (
        <Tabs key={String(!!a && !!b)} defaultValue="summary">
          <TabsList aria-label="Comparison stats">
            <TabsTrigger value="summary">Overview</TabsTrigger>
            <TabsTrigger value="style">Playing style</TabsTrigger>
            <TabsTrigger value="maps">Maps</TabsTrigger>
            {a && b && <TabsTrigger value="major">Singapore</TabsTrigger>}
          </TabsList>
          {a && b && (
            <TabsContent value="major">{tournamentMatrix}</TabsContent>
          )}
          <TabsContent value="summary">
            {dateNotes()}
            <Matrix
              players={players}
              rows={read.metrics.map((r) => ({
                ...r,
                dates:
                  r.key === "recent" || r.key === "adr"
                    ? [lastSeries(players[0]), lastSeries(players[1])]
                    : undefined,
              }))}
              caption="Recorded performance"
            />
            <p className="compare-note">
              Rating 3.0 covers three months. Recent form and ADR use their own
              series dates. ADR is average damage per round. N/A means the value
              was unavailable.
            </p>
          </TabsContent>
          <TabsContent value="style">
            {dateNotes(true)}
            <Matrix
              players={players}
              rows={read.traits}
              scale
              caption="Playing style out of 100"
            />
            <p className="compare-note">
              Each trait uses a 0–100 scale. N/A means the source has no value
              for that player.
            </p>
          </TabsContent>
          <TabsContent value="maps">
            {read.maps.length ? (
              <>
                <Matrix
                  players={players}
                  caption="Average rating and number of maps"
                  rows={read.maps.map((m) => ({
                    label: m.map_name,
                    left: m.left?.rating ?? null,
                    right: m.right?.rating ?? null,
                    sample: [m.left?.maps ?? null, m.right?.maps ?? null],
                    dates: [
                      players[0].map_profile?.find(
                        (a) => a.map_name === m.map_name,
                      )?.last_date,
                      players[1].map_profile?.find(
                        (a) => a.map_name === m.map_name,
                      )?.last_date,
                    ],
                    digits: 2,
                  }))}
                />
                <p className="compare-note">
                  Average rating, sample size and last recorded date on each
                  map. N/A means no recorded rating.
                </p>
              </>
            ) : (
              <p className="compare-note">
                Neither player has map ratings on record. You can still compare
                their overall stats and playing style.
              </p>
            )}
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}
