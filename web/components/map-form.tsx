import { useState, useRef, useLayoutEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  clubKey,
  dateLabel,
  number,
  type Match,
  type Player,
} from "@/lib/data";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";

type Datum = {
  id: string;
  value: number | null;
  label: string;
  opponent: string;
  date: string;
  match?: string;
};
const metrics = [
  ["kills", "Kills"],
  ["deaths", "Deaths"],
  ["adr", "ADR"],
] as const;

function Plot({
  points,
  unit,
  digits = 0,
}: {
  points: Datum[];
  unit: string;
  digits?: number;
}) {
  const windowRef = useRef<HTMLDivElement>(null);
  const [id, choose] = useState<string>();
  const active = points.find((p) => p.id === id) ?? points.at(-1)!;
  useLayoutEffect(() => {
    const el = windowRef.current;
    const bar = el?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!el || !bar) return;
    // Keep the selected map in view when the number of visible bars changes.
    // Moving the local strip avoids jumping the entire profile to this chart.
    const reveal = () => {
      const strip = el.getBoundingClientRect();
      const bounds = bar.getBoundingClientRect();
      if (bounds.right > strip.right)
        el.scrollLeft += bounds.right - strip.right;
      else if (bounds.left < strip.left)
        el.scrollLeft -= strip.left - bounds.left;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [active.id, points.length]);
  const ceiling = Math.max(1, ...points.map((p) => p.value ?? 0));
  const display = (p: Datum) =>
    p.value === null ? "N/A" : p.value.toFixed(digits);
  const describe = (p: Datum) =>
    [p.label, p.opponent, dateLabel(p.date), unit + " " + display(p)].join(
      ", ",
    );
  return (
    <>
      <div
        ref={windowRef}
        className="plot-window"
        role="group"
        aria-label={unit + " in chronological order"}
      >
        <div className="map-plot">
          {points.map((p, i) => (
            <button
              type="button"
              key={p.id}
              aria-label={describe(p)}
              aria-pressed={p === active}
              tabIndex={p === active ? 0 : -1}
              onClick={() => choose(p.id)}
              onKeyDown={(e) => {
                const to = (
                  {
                    ArrowLeft: i - 1,
                    ArrowRight: i + 1,
                    Home: 0,
                    End: points.length - 1,
                  } as Record<string, number>
                )[e.key];
                if (to === undefined) return;
                e.preventDefault();
                if (!points[to]) return;
                choose(points[to].id);
                (
                  e.currentTarget.parentElement?.children[
                    to
                  ] as HTMLButtonElement
                )?.focus();
              }}
            >
              <span>{display(p)}</span>
              <span className="plot-bar">
                <i
                  style={{ height: ((p.value ?? 0) / ceiling) * 100 + "%" }}
                  data-empty={p.value === null}
                />
              </span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="plot-key" aria-live="polite" aria-atomic="true">
        <div>
          <strong>
            {active.label} vs {active.opponent}
          </strong>
          <span>{dateLabel(active.date)}</span>
        </div>
        {active.match ? (
          <Link
            className="action-link"
            to={"/history/" + encodeURIComponent(active.match)}
          >
            Open match <ArrowRight />
          </Link>
        ) : (
          <strong>
            {unit} {display(active)}
          </strong>
        )}
      </div>
    </>
  );
}
export function MapForm({ records, team }: { records: Match[]; team: string }) {
  const rows = records
    .flatMap((m) =>
      (m.player_maps ?? []).map((line) => ({
        ...line,
        id: m.match_id + "/" + line.position,
        label: line.map_name,
        opponent:
          clubKey(m.team1_name) === clubKey(team) ? m.team2_name : m.team1_name,
        date: m.starts_at || m.match_date || "",
        match: m.match_id,
      })),
    )
    .filter((p) => Number.isFinite(Date.parse(p.date)))
    .sort(
      (a, b) =>
        Date.parse(a.date) - Date.parse(b.date) || a.position - b.position,
    )
    .slice(-12);
  if (!rows.length) return null;
  const choices = metrics.filter(([field]) =>
    rows.some((p) => Number.isFinite(p[field])),
  );
  if (!choices.length) return null;
  const points = (key: (typeof metrics)[number][0]) =>
    rows.map((p) => ({ ...p, value: number(p[key]) }));
  return (
    <section className="series-summary player-form">
      <div className="section-heading roster-head">
        <h2>Map performance</h2>
        <p>
          {rows.length === 1
            ? "One recorded map"
            : "Last " + rows.length + " maps with player stats"}
        </p>
      </div>
      <Tabs defaultValue={choices[0][0]}>
        <TabsList aria-label="Map performance metric">
          {choices.map(([key, label]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {choices.map(([key, label]) => (
          <TabsContent key={key} value={key}>
            <Plot
              points={points(key)}
              unit={label}
              digits={key === "adr" ? 1 : 0}
            />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
export function SeriesForm({
  records,
}: {
  records: NonNullable<Player["form_timeline"]>;
}) {
  const points = records.slice(-12).map((r, i) => ({
    id: r.date + "/" + i,
    value: number(r.rating ?? r.average_rating),
    label: "S" + (i + 1),
    opponent: r.opponent_name || "unrecorded opponent",
    date: r.date,
  }));
  if (points.length < 2) return null;
  return (
    <section className="series-summary player-form">
      <div className="section-heading roster-head">
        <h3>Series rating</h3>
        <p>Last {points.length} rated series</p>
      </div>
      <Plot points={points} unit="Rating" digits={2} />
    </section>
  );
}
