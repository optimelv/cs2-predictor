import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/search-field";
import { Scoreboard, MapResults } from "@/components/scoreboard";
import { MatchRow } from "@/components/match-row";
import { State } from "@/components/common";
import { dateLabel, type DeskData, record, type Match } from "@/lib/data";

type HistoricalMatch = Omit<Match, "maps"> & {
  match_date?: string;
  maps?: { map_name: string; score1?: number; score2?: number }[];
  map_results?: Match["map_results"];
};
export function History({ data }: { data: DeskData | null }) {
  const { "*": id } = useParams();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [cursor, setCursor] = useState("");
  const [rows, setRows] = useState<HistoricalMatch[]>([]);
  const [loadedId, setLoadedId] = useState<string | undefined>(undefined);
  const displayed = loadedId === id ? rows : [];
  const [next, setNext] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [attempt, retry] = useState(0);
  function submit(value: string) {
    if (value.trim() === search && !error) return;
    // Clear the previous result and enter the loading state in the same render.
    setLoading(true);
    setError("");
    setRows([]);
    setNext(null);
    setCursor("");
    setSearch(value.trim());
    retry((n) => n + 1);
  }
  const [error, setError] = useState("");
  useEffect(() => {
    setCursor("");
    setRows([]);
    setNext(null);
    setLoadedId(undefined);
    setTotal(0);
  }, [id]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      resource: "matches",
      history: "1",
      limit: "40",
      q: id ? "" : search,
    });
    if (cursor && !id) params.set("cursor", cursor);
    if (id) {
      params.set("id", id);
      params.set("detail", "full");
    }
    fetch("/api/catalog?" + params, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((raw) => {
        if (controller.signal.aborted) return;
        if (
          !record(raw) ||
          raw.ok !== true ||
          !Array.isArray(raw.data) ||
          !record(raw.pagination)
        )
          throw Error();
        const incoming = raw.data.filter(
          (m): m is HistoricalMatch =>
            record(m) &&
            typeof m.match_id === "string" &&
            typeof m.team1_name === "string" &&
            typeof m.team2_name === "string",
        );
        setRows((previous) =>
          cursor && !id ? [...previous, ...incoming] : incoming,
        );
        setLoadedId(id);
        setTotal(Number(raw.pagination.total) || 0);
        setNext(
          typeof raw.pagination.next_cursor === "string"
            ? raw.pagination.next_cursor
            : null,
        );
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "The stored results could not be loaded. Retry to check again.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, search, cursor, attempt]);
  return (
    <>
      <Link className="back-link" to={id ? "/history" : "/matches"}>
        ← {id ? "All stored results" : "Current match desk"}
      </Link>
      <header className="page-heading">
        <div>
          <h1 tabIndex={-1}>
            {id ? "Stored match result" : "Results archive"}
          </h1>
          {!id && (
            <p>
              Search recorded Tier 1 and selected Tier 2 matches by team or
              event.
            </p>
          )}
        </div>
        {!id && !loading && !error && (
          <span className="count">{total.toLocaleString("en-GB")} series</span>
        )}
      </header>
      {!id && (
        <form
          className="archive-tools"
          onSubmit={(e) => {
            e.preventDefault();
            submit(query);
          }}
        >
          <SearchField
            label="Team or tournament"
            placeholder="Team or event"
            id="history-search"
            value={query}
            onChange={(v) => {
              setQuery(v);
              if (!v) submit("");
            }}
          />
          <Button type="submit" disabled={loading}>
            Search archive
          </Button>
        </form>
      )}
      {error && (
        <State title="Archive unavailable" description={error}>
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            Retry archive
          </Button>
        </State>
      )}
      {loading && <p role="status">Loading stored results…</p>}
      {!loading && !error && !displayed.length && (
        <State
          title={
            id
              ? "Stored match not found"
              : "No stored results match this search"
          }
          description="Try another team or return to the full archive."
        />
      )}
      <div className="match-list">
        {displayed.map((m) =>
          id ? (
            <section
              className="evidence-section archive-entry"
              key={m.match_id}
            >
              <h2>{m.event_name}</h2>
              <p>
                {dateLabel(m.match_date || m.starts_at)}
                {m.round_name ? " · " + m.round_name : ""}
              </p>
              <Scoreboard match={{ ...m, status: "finished" }} data={data} />
              {m.winner_name && <p>Winner · {m.winner_name}</p>}
              {m.maps?.length || m.map_results?.length ? (
                <MapResults
                  match={m}
                  maps={m.maps?.length ? m.maps : m.map_results!}
                />
              ) : null}
              <p className="subline">
                Stored source result. No pre-match forecast is reconstructed
                here.
              </p>
              {Array.isArray(m.lineups?.team1) &&
                m.lineups.team1.length > 0 && (
                  <p>
                    {m.team1_name}:{" "}
                    {m.lineups.team1
                      .map((p) => (typeof p === "string" ? p : p.nickname))
                      .join(", ")}
                  </p>
                )}
              {Array.isArray(m.lineups?.team2) &&
                m.lineups.team2.length > 0 && (
                  <p>
                    {m.team2_name}:{" "}
                    {m.lineups.team2
                      .map((p) => (typeof p === "string" ? p : p.nickname))
                      .join(", ")}
                  </p>
                )}
            </section>
          ) : (
            <MatchRow
              key={m.match_id}
              data={data}
              archive
              match={{ ...m, status: "finished", maps: undefined }}
            />
          ),
        )}
      </div>
      {!id && next && !error && (
        <Button
          className="load-more"
          variant="outline"
          disabled={loading}
          onClick={() => setCursor(next)}
        >
          Load more stored results
        </Button>
      )}
    </>
  );
}
