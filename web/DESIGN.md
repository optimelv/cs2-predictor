# StrikeSignal Matchday interface system

Updated 26 December 2026. Open [the rendered gallery](https://cs2-predictor-ebon.vercel.app/#/system)
to exercise the product components. `web/styles.css` owns the tokens. `web/reports.css` applies them to scorecards and player reports.
The public data, API adapters and older simulator have independent release contracts.

## Why this stack

React 19 and TypeScript already support route splitting, typed match data, resize-aware
connectors and interactive dialogs. Vite emits a static entry for Vercel. Tailwind 4
and the existing [shadcn skill](https://ui.shadcn.com/docs/skills) with Base UI own
the controls and keyboard behaviour. Keep the existing hash links and static
fallback. A second UI runtime would duplicate the focus, theme and loading logic.

## Visual direction

The lead combines an original two-tone operator illustration with a hand-controlled
five-series scoreboard. The next row pairs the next fixtures or latest results with
dated Valve standings. Three map illustrations introduce the tournament list.
Lower links open a real player comparison, the simulator and the model record.
When the calendar is quiet, lead with completed results and dated archive entries.
A missing feed gets an explicit retry. The full player archive loads on routes
that use profiles. The comparison preserves its URL if the request fails.

Taste informed the editorial layout and visual review. Jakub Krehel's interface
guidance informed palette, alignment, typography and input states. Emil Kowalski's
guidance informed motion, touch feedback, keyboard focus and reduced motion.
The GBrain component index, [BoardUI](https://www.boardui.com/),
[Kargul](https://kargul.studio/ui-kits) and [AlignUI](https://www.alignui.com/)
informed calendar density, tab hierarchy and reusable field states. The review
also used [AI for UI](https://aiforui.dev/skills) as a checklist for responsive
stress cases. The controls remain in the existing shadcn registry. No commercial
kit was imported. [Scrapling](https://github.com/d4vinci/Scrapling) was reviewed
separately. The optional scorecard import reads the open Cito CSV sample and the CS2 Majors directory. It makes no requests to HLTV.

## Foundations

| Role | Dark | Light |
|---|---|---|
| Canvas | #101113 | #f5f4f1 |
| Surface | #1b1c20 | #ffffff |
| Secondary | #292a30 | #eae8e4 |
| Main text | #f6f5f2 | #18191d |
| Secondary text | #b2b3bc | #595a62 |
| Rule | #34353b | #dcdad6 |
| Signal | #ff7949 | #ae360a |
| Status | #74d7aa | #16704c |
| Focus | #f6f5f2 | #a3350c |

The poster keeps the same dark backing, warm white type and #ff703e action in
both themes. Scores use aligned numerals and weight to reinforce the winner.
Use locally hosted Anton for display titles and Instrument Sans for the data
surface. Keep text as HTML. Team names wrap and score columns keep their width.
Give calendar dates their full line box. Keep real zero values visible.

The frame is 1336px wide including gutters of 16–48px. The lead grid uses a 2.1 to 1
split on wide screens. On a phone the poster precedes the scoreboard. Use multiples
of 4px from the spacing scale, 14px on cards, 10px on controls and 6px on crest
frames. Use a single centered contain-fit image, with initials when a logo fails.
Keep horizontal scrolling inside the labeled draw. A stage change resets the horizontal position. Stage switches use labeled buttons or a compact native select. The gallery also exercises multi-stage jump links and keyboard focus.

## Product composition and case matrix

| Composition | Cases that must remain covered | Contract |
|---|---|---|
| Header/navigation | 320px, desktop, current route, keyboard | Brand and controls first. Phone nav on second row. One current-route indicator |
| Page/object heading | long title, one action, narrow viewport | Shared gap. Action moves below on phone. No manual per-title offset |
| Landing | empty feed, failed load, live/final/unknown forecast, phone | Five series at most. Use results between tournaments. Load the player archive on demand |
| Rankings | official-only team, stale model rank, ambiguous rosters, absent forecast | Dated official VRS and model Elo stay separate. Sort by either rank. Show the difference only when both ranks exist. The table header stays in view while scrolling |
| Match row | fixture, result, missing forecast, cancelled, long team, failed crest | Two team rows, numeric column, separate context. Genuine zero stays zero. Missing stays dash |
| Match list | multiple days, empty filter, more results, saved picks | Day separators. Schedule and Results are disjoint. Following is explicitly personal |
| Event list | current, archived, undated, search empty, long event name | Current/Archive/Dates pending are disjoint. No duplicate All view |
| Event coverage | complete reconstruction, published partial draw, unknown format, retry | Count all stored matches. State what is actually known |
| Series card | zero, missing score, long name, detail expanded, TBD draw | One shared `Series` component used in events and showcase |
| Bracket lane | complete knockout, multiple groups, third place, absent edges, phone scroll | Round arrows and stage jumps share a scroll region. Expansion remeasures paths |
| Partial archive | assigned plus unassigned results, pagination, source overlap | No stored result disappears. No fabricated round. Only exact one-to-one cross-provider duplicates collapse |
| Player/profile | portrait missing, old stats, missing trait, comparison | Preserve source dates. Unknown and zero differ. Closing and Clutching stay separate |
| Data recovery | initial load, refresh, API failure, retry, older snapshot | Keep verified content. Visible retry. Never relabel old data as fresh |
| Comparison | one player, two players, swap, replace either, incomplete map, profile round trip | One shared 25% centre column, 30% on small screens. Portrait centres line up with table values. Dates belong to each source, including individual maps. No automatic third selection |
| Directory | long names, source date, sort by rating, sample or name | Keep touch targets 44px. Pair text and portrait. Small screens keep rating, maps and the compare action. Open a profile to inspect dates |
| Team search | alias, empty, zero points, missing forecast | Default to the tracked circuit and the latest Valve top 30. Include historical clubs in All teams. Keep the global ranking when filtering and preserve the search on return. One row per club. Align official rank, VRS points and Elo separately. Hide points and raw Elo first on narrow screens. Keep both rankings and the difference visible |
| Scoreboard | final, no lineup, zero, maps present or unavailable | Scores between team identities. Emphasize only a known winner. Finished series link to results and tournament, with existing picks preserved |
| Archive | repeated search, pagination, retry after failure, clear, result deep link | An identical query retains rows. Retry a failed page in place. Drop the text filter from a detail fetch |
| Tournament | one stage, Swiss, multiple lanes, placement, unassigned | Stage counts describe slots. Show a single lane and scope scroll and arrows to it. Keep all verified results searchable by team and round in Matches |
| Shared mark | app header, tab, classic view, embedded results | Cut S silhouette in a 32-unit square. Use orange over graphite in the browser icon. Fit club marks without cropping. A failed image retains initials |
| Inputs/overlays | focus, disabled, selected, busy, validation, Escape | Installed Base UI primitives own behavior. Focus returns to trigger |

Installed primitive families and their interaction matrix live on `/#/system`.
The same page mounts real long-name, score-zero, unknown-score, TBD and connected
bracket compositions. The gallery imports the production components.
New cases must first extend this matrix and the rendered reference. New layout
exceptions require a shared composition or token. do not add one-off offsets.

## Roster and result details

- Five roster cards stay on one row. On narrow screens slide the row horizontally or tab to the next linked profile. Keep the date and source visible. Display the coach separately with a source and the relevant tournament. Never infer a coach from an extra player.
- Match photos and player profiles by team and nickname together. Try the next verified image if one fails. Reserve the portrait space before loading. A roster-only link opens a dated profile with confirmed appearances on the correct side. Never show team results as individual appearances or invent statistics for comparison.
- Keep transparent artwork centered in both themes. Place each image at 84% inside a square with no clipping, halo or backplate. Use team-specific contrast treatments for verified monochrome marks. Reserve a single neutral edge for unfamiliar remote artwork. Use initials only if artwork is missing or fails. Keep text readable when motion is reduced.
- Keep series score, map winners, time played, round scores, recorded lineups and pre-match forecast independent. Do not infer missing maps, substitute an updated roster or display a retrospective calculation as an earlier pick.
- Use the S mark for the browser tab and page header. Use spacing, commas or separate rows for metadata. The footer follows all content and reaches the viewport bottom on short pages.

## Draw, ranking and freshness rules

- Resolve event IDs through reviewed aliases. Preserve completed scores and their
  source rounds as the provider window advances. Retire withdrawn fixtures.
  Keep ambiguous rematches and conflicting scores available for review.
- Split numbered Swiss stages by explicit round evidence. Preserve unknown rounds
  as unknown. Keep upper, lower and placement paths apart. Stable slot IDs survive
  rescheduling. A corrected score takes precedence over a stale winner.
- Connect knockout rounds only when the winner is unambiguous. Reconstruct only a
  complete single-elimination field with one champion, an identified final, one
  loss per eliminated team and all series accounted for. Label the reconstruction.
  Publish a format guide with placeholders until a real draw is known.
- Display the dated official Valve ranking separately from Elo. Ambiguous rosters
  receive no arbitrary VRS rank. Predicted VRS stays unavailable until
  roster and prize inputs support a validated forecast.
- Distinguish source checks, result dates and profile verification dates.
  A timestamp-only profile poll does not publish a release. A feed with no players
  leaves the lineup date intact. An old or failed feed pauses new picks.

## Motion and interaction

Fine pointers receive restrained hover feedback. Press, arrow, series and tab
transitions take 150–180ms. The map crop can move for 280ms. Use the shared
ease-out curve. The previous tab leaves layout immediately. Scores remain still.
The refresh indicator spins only during requests. Keyboard input suppresses
decorative movement. Reduced motion retains color feedback and uses instant
round scrolling. Measure connectors immediately on changes in content and size.

## Match detail and player performance

- Related links use the same 30px leading slot, 12px gap, 60px minimum row and aligned trailing arrow. Separate the rows with a single rule. Rows grow with their labels.
- Fit complete steps when a strip first opens. In small containers show two, three or four whole player cards. Let map controls fill both rows if a single row would crowd the labels. Start charts at the latest full group of bars and keep the values accessible from the keyboard.
- Reuse PlayerTiles in team and match views. Use one five-column lineup per side. In narrow containers keep the five positions in one horizontally scrollable row with keyboard focus visible, rather than wrapping into a second row. Portraits use contain, bottom centre and a fixed aspect ratio. Limit thumbnails to 96px. Long names wrap above a common score baseline.
- Select a map with shadcn tabs. A missing player line never yields a zero, and an unavailable map has no stats button. Publish derived series totals only for uniform, complete fives. Derive damage averages by rounds, and preserve provider totals independently when supplied. Archive corrections invalidate incompatible reports. Show links to sources under Data & model.
- When there is no match lineup, display an event squad only if the stored tournament and both clubs match exactly. Label it as a tournament roster, give the time window and keep it out of appearance histories and predictions.
- In a tournament directory the count, rating, picker, comparison and return links all use that event. Include a participant with event stats even if they have no three-month profile. Keep the compare action at the right edge on small screens and move ADR and K/D into the comparison.
- Keep event totals, the three-month sample and the most recent twelve available map reports distinct. A comparison uses event numbers only when both identities match the same event. Bars use a zero baseline, include text values and expose the opponent, date and match link on selection. Preserve keyboard arrows, Home and End and do not animate the data values. The horizontal plot scrolls independently from the page.

## Review

- `npm run check` validates TypeScript, the production build, data and API contracts,
  promotion, privacy boundaries, spacing tokens and semantic colors.
- `npm run test:product` exercises both themes, keyboard and reduced motion, narrow
  through desktop layouts, the offline retry, deferred comparison, real archive
  results and the draw controls. It visits all three tabs for every listed event
  at 320px and 1440px. Additional format tests cover Swiss, GSL, single and double
  elimination, postponed matches and corrected winners.
- Inspect the cover at 320, 390, 768, 1024 and 1440px. The compact game label and
  dense scoreboard are deliberate. The page ends when the next useful action is
  reachable. External media is blocked during automated review. Synthetic
  contrasting and failed artwork tests cover fallback geometry. Physical devices
  and remote portrait availability require separate verification.
