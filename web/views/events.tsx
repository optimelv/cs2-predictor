import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { SearchField } from "@/components/search-field";
import { Crest } from "@/components/crest";
import {
  dateLabel,
  eventPhase,
  canonicalEventId,
  record,
  mergeMatches,
  teamKey,
  participantNames,
  eventMatches,
  type DeskData,
  type Event,
  type Match,
} from "@/lib/data";
import { Series } from "@/components/series";
import { State, Team } from "@/components/common";
import { RoundViewport } from "@/components/round-viewport";
import { BracketLane } from "@/components/bracket-lane";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Follow } from "@/components/follow";
import { eventIsProductEligible } from "../../docs/lib/snapshot.js";
import { uniqueEventResults } from "../../server/event-results.js";
import { compileBracketContract } from "../../server/bracket-contract.js";

export type Tree = {
  unassigned?: Match[];
  coverage?: {
    known_matches: number;
    placed_matches: number;
    unassigned_matches: number;
    complete: boolean;
  };
  source: string;
  lanes: {
    id: string;
    label: string;
    rounds: { id: string; label: string; matches: Match[] }[];
  }[];
};
function EventDetail({ event, data }: { event: Event; data: DeskData }) {
  const [archive, setArchive] = useState<{ id: string; rows: Match[] } | null>(
    null,
  );
  const [archiveError, setArchiveError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(12);
  useEffect(() => {
    const controller = new AbortController();
    setArchiveError(false);
    fetch("/api/catalog?resource=brackets&id=" + encodeURIComponent(event.id), {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((raw) => {
        const rows = raw?.data?.[0]?.matches;
        if (!Array.isArray(rows)) throw Error();
        setArchive({
          id: event.id,
          rows: rows.filter(
            (m): m is Match =>
              record(m) &&
              typeof m.match_id === "string" &&
              typeof m.team1_name === "string" &&
              typeof m.team2_name === "string",
          ),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setArchiveError(true);
      });
    return () => controller.abort();
  }, [event.id, attempt]);
  const local = eventMatches(event, data);
  const matches: Match[] = uniqueEventResults(
    mergeMatches(archive?.id === event.id ? archive.rows : [], local),
  );
  const tree = useMemo(() => {
    const refreshed = {
      ...event,
      bracket: event.bracket
        ? {
            ...event.bracket,
            rounds: event.bracket.rounds?.map((r) => ({
              ...r,
              matches: r.matches?.map((m) => ({
                ...m,
                ...matches.find((n) => n.match_id === m.match_id),
                slot_id: m.slot_id,
              })),
            })),
          }
        : undefined,
    };
    return compileBracketContract(refreshed, matches, null) as Tree;
  }, [event, data, archive]);
  const [stage, setStage] = useState("");
  const [teamFilter, findTeam] = useState("");
  const activeStage = tree.lanes.find((l) => l.id === stage) ?? tree.lanes[0];
  const visibleMatches = matches.filter((m) =>
    [m.team1_name, m.team2_name, m.round_name, m.stage_name]
      .join(" ")
      .toLowerCase()
      .includes(teamFilter.trim().toLowerCase()),
  );
  const guide = tree.source === "format";
  const unassigned = tree.unassigned || [];
  const participants = participantNames([
    ...(event.participants || []),
    ...matches.flatMap((m) => [m.team1_name, m.team2_name]),
  ]);
  return (
    <>
      <Link to="/events" className="back-link">
        <ArrowLeft aria-hidden="true" />
        All events
      </Link>
      <header className="object-header">
        <div>
          <p className="subline">
            {event.product_tier === "tier_2"
              ? "Tier 2 main event"
              : "Tier 1 main event"}
          </p>
          <h1 tabIndex={-1}>{event.name}</h1>
          <p>
            {!event.start_date && eventPhase(event) === "archive"
              ? "Dates unavailable"
              : dateLabel(event.start_date)}
            {event.end_date &&
              event.end_date !== event.start_date &&
              event.start_date && <> – {dateLabel(event.end_date)}</>}
            {event.location && <> {event.location}</>}
          </p>
        </div>
        <Follow kind="events" id={event.id} name={event.name} />
      </header>
      <div className="event-summary" aria-label="Event coverage">
        <div>
          <strong>{matches.length}</strong>
          <span>Recorded series</span>
        </div>
        <div>
          <strong>{participants.length}</strong>
          <span>Known teams</span>
        </div>
        <div>
          <strong>{tree.lanes.length ? tree.lanes.length : "N/A"}</strong>
          <span>
            {tree.lanes.length === 1 ? "Draw section" : "Draw sections"}
          </span>
        </div>
      </div>
      {archiveError ? (
        <Alert>
          <AlertTitle>Stored results could not be loaded</AlertTitle>
          <AlertDescription>
            The published snapshot remains visible.{" "}
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              Retry stored results
            </Button>
          </AlertDescription>
        </Alert>
      ) : archive?.id !== event.id ? (
        <p className="subline" role="status">
          Checking stored event results…
        </p>
      ) : null}
      <Tabs defaultValue="tree">
        <TabsList aria-label="Event view">
          <TabsTrigger value="tree">Bracket</TabsTrigger>
          <TabsTrigger value="matches">Matches ({matches.length})</TabsTrigger>
          <TabsTrigger value="teams">Teams ({participants.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="tree">
          <div className="section-heading draw-title">
            <h2>
              {guide
                ? "Format guide"
                : tree.source === "reconstructed"
                  ? "Reconstructed tournament path"
                  : tree.source === "schedule"
                    ? "Match schedule"
                    : "Published rounds"}
            </h2>
            {(guide ||
              tree.source === "reconstructed" ||
              tree.source === "schedule" ||
              unassigned.length > 0) && (
              <p>
                {guide
                  ? "Pairings will appear when the draw is confirmed."
                  : tree.source === "reconstructed"
                    ? "Every connection follows a recorded winner. Round positions are reconstructed from the complete knockout results."
                    : tree.source === "schedule"
                      ? "The schedule is available. Round assignments are pending."
                      : "Series without confirmed rounds are listed below the draw."}
              </p>
            )}
          </div>
          {!tree.lanes.length ? (
            <State
              title="The draw is not available yet"
              description="The event remains in the calendar. Verified pairings will appear here when published."
            />
          ) : (
            <>
              <div className="event-draw">
                {tree.lanes.length > 1 && (
                  <>
                    <select
                      className="stage-select"
                      aria-label="Tournament stage"
                      value={activeStage.id}
                      onChange={(e) => setStage(e.target.value)}
                    >
                      {tree.lanes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label} (
                          {l.rounds.reduce((n, r) => n + r.matches.length, 0)})
                        </option>
                      ))}
                    </select>
                    <div
                      className="stage-options"
                      role="group"
                      aria-label="Tournament stage"
                    >
                      {tree.lanes.map((l) => (
                        <Button
                          variant={
                            l.id === activeStage.id ? "default" : "outline"
                          }
                          aria-pressed={l.id === activeStage.id}
                          key={l.id}
                          onClick={() => setStage(l.id)}
                        >
                          {l.label}
                          <span>
                            (
                            {l.rounds.reduce((n, r) => n + r.matches.length, 0)}
                            )
                          </span>
                        </Button>
                      ))}
                    </div>
                  </>
                )}
                <RoundViewport key={activeStage.id} lanes={[activeStage]}>
                  <BracketLane
                    lane={activeStage}
                    renderSeries={(m) => (
                      <Series
                        match={m}
                        data={data}
                        formatGuide={
                          guide &&
                          (!m.match_id || m.match_id.startsWith("::slot:"))
                        }
                      />
                    )}
                  />
                </RoundViewport>
              </div>
            </>
          )}
          {!!unassigned.length && (
            <section className="unassigned-results">
              <div className="section-heading">
                <h2>{unassigned.length} results without a round assignment</h2>
                <p>The source records these results without a round.</p>
              </div>
              <div className="match-grid">
                {unassigned.slice(0, limit).map((m) => (
                  <Series key={m.match_id} match={m} data={data} />
                ))}
              </div>
              {limit < unassigned.length && (
                <Button
                  className="load-more"
                  variant="outline"
                  onClick={() => setLimit((n) => n + 24)}
                >
                  Show more stored results
                </Button>
              )}
            </section>
          )}
        </TabsContent>
        <TabsContent value="matches">
          {matches.length > 6 && (
            <div className="directory-tools">
              <SearchField
                label="Find a team or round"
                value={teamFilter}
                onChange={findTeam}
              />
              <span role="status">
                {visibleMatches.length} of {matches.length} series
              </span>
            </div>
          )}
          <div className="match-grid">
            {visibleMatches.length ? (
              visibleMatches.map((m) => (
                <Series key={m.match_id} match={m} data={data} showRound />
              ))
            ) : teamFilter ? (
              <State
                title="No matching series"
                description="Try another team or round."
              />
            ) : (
              <State
                title="No published matches yet"
                description="The schedule has not been confirmed. Check back after the next verified update."
              />
            )}
          </div>
        </TabsContent>
        <TabsContent value="teams">
          <div className="team-grid">
            {participants.length ? (
              participants.map((n) => (
                <Link
                  key={n}
                  className="team-tile"
                  to={"/teams/" + encodeURIComponent(n)}
                >
                  <Team name={n} data={data} />
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              ))
            ) : (
              <State
                title="The field is not confirmed"
                description="Teams will appear after their participation is verified."
              />
            )}
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
export function EventList({ data }: { data: DeskData }) {
  const { "*": selected } = useParams();
  const [query, setQuery] = useState("");
  const [chosenFilter, setFilter] = useState("");
  const events = data.snapshot.coverage.events.filter((e) =>
    eventIsProductEligible(e),
  );
  const unique = events.filter(
    (e, i) => events.findIndex((x) => x.id === e.id) === i,
  );
  const filter =
    chosenFilter ||
    (unique.some((e) => eventPhase(e) === "current")
      ? "current"
      : unique.some((e) => eventPhase(e) === "archive")
        ? "archive"
        : "unscheduled");
  const current = unique.find((e) => e.id === canonicalEventId(selected));
  const rows = unique
    .filter(
      (e) =>
        [e.name, e.location]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()) && eventPhase(e) === filter,
    )
    .sort((a, b) => {
      if (filter === "archive")
        return (
          (b.end_date || b.start_date || "").localeCompare(
            a.end_date || a.start_date || "",
          ) || a.name.localeCompare(b.name)
        );
      const today = new Date().toISOString().slice(0, 10);
      const bucket = (e: Event) =>
        e.start_date && e.start_date >= today ? 0 : e.start_date ? 2 : 1;
      return (
        bucket(a) - bucket(b) ||
        (bucket(a) === 2
          ? (b.start_date || "").localeCompare(a.start_date || "")
          : (a.start_date || "").localeCompare(b.start_date || ""))
      );
    });
  if (current)
    return <EventDetail key={current.id} event={current} data={data} />;
  if (selected)
    return (
      <>
        <State
          title="Event not found"
          description="This event is not part of the supported calendar. Return to All events to choose another."
        />
        <Link className="back-link" to="/events">
          All events
        </Link>
      </>
    );
  return (
    <>
      <header className="page-heading">
        <div>
          <h1 tabIndex={-1}>Events</h1>
          <p>Follow the draw from opening matches to the grand final.</p>
        </div>
        <span className="count">{rows.length} events</span>
      </header>
      <div className="event-toolbar">
        <Tabs value={filter} onValueChange={(v) => setFilter(String(v))}>
          <TabsList aria-label="Filter events">
            <TabsTrigger value="current">Current & upcoming</TabsTrigger>
            <TabsTrigger value="archive">Archive</TabsTrigger>
            {unique.some((e) => eventPhase(e) === "unscheduled") && (
              <TabsTrigger value="unscheduled">Dates pending</TabsTrigger>
            )}
          </TabsList>
        </Tabs>
        <SearchField
          label="Search events"
          id="event-search"
          value={query}
          onChange={setQuery}
          placeholder="Find a tournament"
        />
      </div>
      <div className="event-list">
        {rows.map((e) => {
          const field = participantNames([
            ...(e.participants || []),
            ...eventMatches(e, data).flatMap((m) => [
              m.team1_name,
              m.team2_name,
            ]),
          ]);
          const past = eventPhase(e) === "archive";
          return (
            <Link
              to={"/events/" + encodeURIComponent(e.id)}
              className="event-row"
              key={e.id}
            >
              <div className="event-date">
                <strong>
                  {e.start_date
                    ? dateLabel(e.start_date).replace(/ \d{4}$/, "")
                    : past
                      ? "N/A"
                      : "TBA"}
                </strong>
                <span>
                  {e.start_date
                    ? e.start_date.slice(0, 4)
                    : past
                      ? "No date recorded"
                      : "Dates pending"}
                </span>
              </div>
              <div className="event-identity">
                <h2>{e.name}</h2>
                <p>
                  {e.product_tier === "tier_2" ? "Tier 2" : "Tier 1"}
                  {e.format?.label &&
                  !/event schedule|pending|^(grand )?final$/i.test(
                    e.format.label,
                  )
                    ? ", " + e.format.label
                    : ""}
                </p>
                <div className="field-preview">
                  {field.slice(0, 4).map((n) => (
                    <Crest
                      key={n}
                      name={n}
                      src={data.assets[teamKey(n)]?.logo_url}
                    />
                  ))}
                  <span>
                    {field.length
                      ? `${field.length} teams`
                      : past
                        ? "Teams unavailable"
                        : "Field pending"}
                  </span>
                </div>
              </div>
              <div className="event-state">
                <span>
                  {past
                    ? "Archived"
                    : e.status === "finished"
                      ? "Finished in source"
                      : e.start_date && Date.parse(e.start_date) > Date.now()
                        ? "Upcoming"
                        : "Status not confirmed"}
                </span>
                {e.location && <span>{e.location}</span>}
              </div>
              <ArrowUpRight className="event-arrow" aria-hidden="true" />
            </Link>
          );
        })}
      </div>
      {!rows.length && !query && filter === "current" ? (
        <State
          title="No current or upcoming events"
          description="Tournament dates will appear here when confirmed."
        >
          <Button variant="outline" onClick={() => setFilter("archive")}>
            Explore the archive
          </Button>
        </State>
      ) : (
        !rows.length && (
          <>
            <State
              title="No events match these filters"
              description="Try another tournament name or return to the full calendar."
            />
            <Button
              variant="outline"
              onClick={() => {
                setQuery("");
                setFilter("");
              }}
            >
              Reset filters
            </Button>
          </>
        )
      )}
    </>
  );
}
