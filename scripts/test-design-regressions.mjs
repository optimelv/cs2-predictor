import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile, access } from "node:fs/promises";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const origin = process.env.PRODUCT_TEST_URL || "http://127.0.0.1:4283";
const output =
  (process.env.STRIKE_QA_DIR || "outputs/product-readiness") +
  "/rounded-review";
const server = process.env.PRODUCT_TEST_URL
  ? null
  : spawn(process.execPath, ["scripts/dev-server.mjs"], {
      env: { ...process.env, PORT: "4283" },
      stdio: "ignore",
    });
let browser, page;
const errors = [],
  checks = [];
async function open(route) {
  await page.goto(origin + "/#/" + route);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator(".freshness")
    .getByRole("button", { name: "Refresh", exact: true })
    .waitFor();
}
async function fits() {
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    ),
    false,
    "No page overflow",
  );
}
try {
  await mkdir(output, { recursive: true });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    await delay(100);
  }
  const chrome =
    process.env.CHROME_BIN ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  let executablePath;
  try {
    await access(chrome);
    executablePath = chrome;
  } catch {}
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  const ctx = await browser.newContext();
  await ctx.route("**/*", (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  );
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  let profileRequests = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/data/players.json") profileRequests++;
  });
  await open("");
  assert.equal(
    profileRequests,
    0,
    "The landing page does not load the profile archive",
  );
  async function expectPair(left, right) {
    // The router can commit the new pair after the initiating click resolves.
    const names = page.locator(".comparison-head a");
    await page.waitForFunction(
      ([first, second]) => {
        const links = document.querySelectorAll(".comparison-head a");
        return (
          links[0]?.textContent === first && links[1]?.textContent === second
        );
      },
      [left, right],
      { timeout: 5000 },
    );
    await names.nth(1).waitFor();
    assert.deepEqual(await names.allTextContents(), [left, right]);
  }
  await page.locator("a.duel").click();
  await expectPair("ZywOo", "donk");
  assert.equal(profileRequests, 1);
  checks.push("Deferred player archive loads on comparison navigation");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of ["Overview", "Playing style", "Maps"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await page.locator(".compare-matrix:visible tbody tr").first().waitFor();
      const offsets = await page.evaluate(() => {
        const centre = (el) => {
          const b = el.getBoundingClientRect();
          return b.left + b.width / 2;
        };
        const heads = [...document.querySelectorAll(".comparison-head a")].map(
          centre,
        );
        const row = [
          ...document.querySelectorAll(".compare-matrix tbody tr"),
        ].find((r) => r.clientWidth);
        return [...row.querySelectorAll("td")].map((cell, i) =>
          Math.abs(centre(cell) - heads[i]),
        );
      });
      assert.ok(
        offsets.length === 2 && offsets.every((x) => x <= 1),
        tab + " centres at " + width + "px " + offsets,
      );
      await fits();
    }
  }
  assert.ok(
    (await page.locator(".compare-matrix td small").count()) > 0,
    "Recorded map sample shown",
  );
  await page.getByRole("button", { name: "Swap players" }).click();
  await expectPair("donk", "ZywOo");
  await page.getByRole("button", { name: "Change donk" }).click();
  await page.getByLabel("Find a player or team").fill("SunPayus");
  await page
    .getByRole("button", { name: "Choose SunPayus", exact: true })
    .click();
  await expectPair("SunPayus", "ZywOo");
  await page.locator(".comparison-head a").first().click();
  await page.getByRole("link", { name: "Back to comparison" }).click();
  await expectPair("SunPayus", "ZywOo");
  await page.setViewportSize({ width: 1280, height: 900 });
  checks.push(
    "Centred comparison, maps, swap, targeted replacement and profile round trip",
  );
  await page.goto(origin + "/");
  await page.locator("a.duel").waitFor();
  await page.route(origin + "/data/players.json", (r) => r.abort(), {
    times: 1,
  });
  await page.locator("a.duel").click();
  await page
    .getByText("Player profiles unavailable", { exact: true })
    .waitFor();
  assert.equal(await page.locator(".comparison-head a").count(), 0);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expectPair("ZywOo", "donk");
  checks.push(
    "A failed player request preserves the comparison link and recovers on refresh",
  );
  await page.route(origin + "/next/desk.json", (r) => r.abort(), {
    times: 1,
  });
  await page.goto(origin + "/");
  await page.getByRole("heading", { name: "Match desk unavailable" }).waitFor();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.locator(".hero-match").waitFor();
  checks.push("The initial offline state has a working retry");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await open("");
    assert.match(await page.locator("h1").innerText(), /Matchday\nbriefing\./i);
    assert.equal(
      await page
        .locator("h1")
        .evaluate(
          (e) =>
            e.getBoundingClientRect().height /
              parseFloat(getComputedStyle(e).lineHeight) <=
            2.05,
        ),
      true,
      "Hero fits two lines",
    );
    await fits();
    const previews = page.locator(".hero-switch button");
    if ((await previews.count()) > 1) {
      const before = await page.locator(".hero-match-teams").innerText();
      await previews.nth(1).click();
      assert.notEqual(
        await page.locator(".hero-match-teams").innerText(),
        before,
      );
    }
    await page.screenshot({
      path: `${output}/home-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Open match desk", exact: false })
      .click();
    await page.locator(".match-row").first().waitFor();
    const matchRadius = await page
      .locator(".match-row")
      .first()
      .evaluate((e) => getComputedStyle(e).borderRadius);
    assert.equal(matchRadius, "14px");
    if (width < 600) {
      const boxes = await page
        .getByRole("tablist", { name: "Filter matches" })
        .getByRole("tab")
        .evaluateAll((els) =>
          els.map((e) => ({
            top: e.getBoundingClientRect().top,
            left: e.getBoundingClientRect().left,
          })),
        );
      assert.equal(boxes[0].top, boxes[1].top);
      assert.equal(boxes[2].top, boxes[3].top);
      assert.equal(boxes[0].left, boxes[2].left);
    }
    assert.ok(await page.locator(".match-day").count());
    for (const heading of await page.locator(".match-day").all()) {
      assert.equal(
        await heading.evaluate((e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          const t = r.getBoundingClientRect(),
            b = e.getBoundingClientRect();
          return (
            t.top >= b.top &&
            t.bottom <= b.bottom &&
            t.left >= b.left &&
            t.right <= b.right
          );
        }),
        true,
        "Complete date text fits its own box",
      );
    }
    await fits();
    await page.screenshot({
      path: `${output}/matches-${width}.png`,
      fullPage: true,
    });
    await open("events");
    assert.equal(
      await page
        .locator(".event-row")
        .first()
        .evaluate((e) => getComputedStyle(e).borderRadius),
      matchRadius,
    );
    await fits();
    await page.screenshot({
      path: `${output}/events-${width}.png`,
      fullPage: true,
    });
    await open("teams");
    assert.ok(await page.getByText("Model Elo rank", { exact: true }).count());
    assert.ok(
      await page.getByText("Official VRS rank", { exact: true }).count(),
    );
    const teamNames = await page
      .locator(".team-directory .team bdi")
      .allTextContents();
    assert.ok(teamNames.length > 10, "Ranking contains real club rows");
    const keys = teamNames.map((s) =>
      s
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim(),
    );
    assert.equal(
      new Set(keys).size,
      keys.length,
      "Teams appear once across case variants",
    );
    await fits();
    await page.screenshot({
      path: `${output}/teams-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Sort by Model Elo rank" }).click();
    const sorted = page.locator('thead th[data-column="rank"]');
    assert.equal(await sorted.getAttribute("aria-sort"), "ascending");
    await page.evaluate(() =>
      window.scrollTo({ top: 820, behavior: "instant" }),
    );
    await page.waitForFunction(
      () =>
        Math.abs(
          document.querySelector(".rank-table thead th").getBoundingClientRect()
            .top,
        ) < 2,
    );
    await open("teams/FURIA");
    await page.locator(".roster-member").first().waitFor();
    const positions = await page
      .locator(".roster-member")
      .evaluateAll((rows) =>
        rows.map((e) => Math.round(e.getBoundingClientRect().top)),
      );
    assert.equal(positions.length, 5);
    assert.equal(new Set(positions).size, 1, "Five players on one row");
    await page
      .locator(".coach-link")
      .filter({ hasText: /coach sidde/i })
      .waitFor();
    await fits();
    await open("history/pandascore%3A1817185");
    await page.getByRole("heading", { name: "Recorded lineups" }).waitFor();
    const card = page.locator(".match-lineups");
    await card.locator(".card-figures").first().waitFor();
    assert.equal(await card.locator("a.roster-member:visible").count(), 10);
    assert.equal(await page.locator('main a[href^="http"]').count(), 0);
    assert.deepEqual(await card.getByRole("tab").allTextContents(), [
      "Series",
      "Dust2",
      "Ancient",
      "Inferno",
      "Cache",
    ]);
    assert.match(await card.innerText(), /77 \/ 40/);
    await card.getByRole("tab", { name: "Dust2" }).click();
    await card.getByText("21 / 7", { exact: true }).first().waitFor();
    assert.equal(await card.locator(".card-figures:visible").count(), 10);
    assert.deepEqual(
      await page.locator(".map-timeline strong").allTextContents(),
      ["Dust2", "Ancient", "Inferno", "Cache"],
    );
    assert.equal(
      await page.locator(".forecast-sides").count(),
      0,
      "No invented pre-match prediction",
    );
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /[\u00b7\u2014]/,
    );
    await fits();
    checks.push(
      `Five roster slots, coach, final maps and lineups, sortable sticky Elo header at ${width}px`,
      `Landing, switchable match preview, rounded match/event cards, date bounds, rankings at ${width}px`,
    );
  }
  await open("history/pandascore%3A1817180");
  await page.locator(".tournament-squads").waitFor();
  assert.equal(
    await page.locator(".tournament-squads .roster-member").count(),
    10,
  );
  assert.match(
    await page.locator(".tournament-squads").innerText(),
    /Match lineups are unconfirmed/,
  );
  assert.equal(
    await page.getByText("Recorded lineups", { exact: true }).count(),
    0,
  );
  const squad = page.locator(".tournament-squads .tile-window").first();
  await squad.getByRole("button", { name: /Next player/ }).click();
  await page.waitForFunction(
    () => document.querySelector(".tournament-squads ul")?.scrollLeft > 3,
  );
  await fits();
  await open("players?sample=singapore");
  await page.getByText("160 profiles from one tournament.").waitFor();
  assert.equal(
    await page.locator(".page-heading .count").textContent(),
    "160 profiles",
  );
  const searchTournament = page.getByLabel("Find a player or team");
  await searchTournament.fill("Techno4K");
  assert.match(
    await page.locator(".player-profile-link").first().getAttribute("href"),
    /hltv%3A20275/,
  );
  await searchTournament.fill("dev1ce");
  assert.match(
    await page.locator(".player-profile-link").first().getAttribute("href"),
    /hltv%3A7592/,
  );
  await searchTournament.fill("fr3nd");
  await page
    .getByRole("button", { name: "Compare player", exact: true })
    .click();
  await page.getByRole("heading", { name: "Choose an opponent" }).waitFor();
  await searchTournament.fill("molodoy");
  await page
    .getByRole("button", { name: "Compare player", exact: true })
    .click();
  await page
    .locator(".compare-matrix")
    .getByText("1.44", { exact: true })
    .first()
    .waitFor();
  await page.getByRole("link", { name: "fr3nd", exact: true }).click();
  await page.getByRole("link", { name: "Back to comparison" }).click();
  await page
    .locator(".compare-matrix")
    .getByText("1.44", { exact: true })
    .first()
    .waitFor();
  await fits();
  await page
    .getByRole("link", { name: "Singapore Major", exact: true })
    .first()
    .click();
  await page.getByText("160 profiles from one tournament.").waitFor();
  await page.getByLabel("Find a player or team").fill("molodoy");
  await page.locator(".player-profile-link").first().click();
  await page.locator(".major-stats").waitFor();
  await page.locator(".map-plot button").first().waitFor();
  const plot = page.locator(".map-plot:visible");
  const selectedInView = () =>
    page.waitForFunction(() => {
      const strip = document.querySelector(".plot-window");
      const selected = strip?.querySelector('[aria-pressed="true"]');
      if (!strip || !selected) return false;
      const outer = strip.getBoundingClientRect(),
        bar = selected.getBoundingClientRect();
      return bar.left >= outer.left - 1 && bar.right <= outer.right + 1;
    });
  await selectedInView();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForFunction(
    () => document.querySelector(".plot-window")?.clientWidth > 900,
  );
  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForFunction(
    () => document.querySelector(".plot-window")?.clientWidth < 320,
  );
  await selectedInView();
  await plot.getByRole("button", { pressed: true }).press("Home");
  await selectedInView();
  assert.equal(
    await plot.locator("button").first().getAttribute("aria-pressed"),
    "true",
  );
  await plot.locator("button").first().press("End");
  assert.equal(
    await plot.locator("button").last().getAttribute("aria-pressed"),
    "true",
  );
  await page.getByRole("tab", { name: "ADR", exact: true }).click();
  await fits();
  await open("players?compare=hltv%3A24144%2Chltv%3A2023");
  await page.getByRole("tab", { name: "Singapore" }).click();
  await page.getByText("1.44", { exact: true }).first().waitFor();
  await fits();
  checks.push(
    "Dated player leaderboard and comparison, keyboard chart, native scorecards and map tabs",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open("teams");
  const circuitCount = await page.locator(".rank-table tbody tr").count();
  const ranks = async () =>
    page
      .locator(".rank-table tbody tr")
      .evaluateAll((rows) =>
        Object.fromEntries(
          rows.map((row) => [
            row.querySelector("bdi").textContent,
            row.querySelector("[data-column=rank]").textContent,
          ]),
        ),
      );
  const before = await ranks();
  await page.getByRole("button", { name: "All teams", exact: true }).click();
  await page
    .locator('.ranking-scope [aria-pressed="true"]')
    .filter({ hasText: "All teams" })
    .waitFor();
  assert.ok(
    (await page.locator(".rank-table tbody tr").count()) >= circuitCount,
  );
  await page.getByRole("button", { name: /^Show more teams/ }).waitFor();
  const after = await ranks();
  for (const name in before)
    if (name in after) assert.equal(after[name], before[name]);
  await page.locator("#team-search").pressSequentially("GOSH", { delay: 3 });
  assert.equal(await page.locator("#team-search").inputValue(), "GOSH");
  await page
    .locator(".rank-table tbody a")
    .filter({ hasText: /GOSH|BC.Game/i })
    .first()
    .click();
  await page.getByRole("link", { name: "Team rankings", exact: true }).click();
  assert.equal(await page.locator("#team-search").inputValue(), "GOSH");
  assert.equal(
    await page
      .getByRole("button", { name: "All teams", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  checks.push(
    "Circuit and archive filters preserve global Elo ranks and search on return",
  );
  // Primary URLs fail in this isolated browser. Satisfy the secondary provider
  // locally to exercise actual lazy loading and fallback without fetching photos.
  const secondary = "https://cdn-api.pandascore.co/images/player/image/**";
  await page.route(secondary, (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="180"><rect width="100%" height="180" fill="white"/></svg>',
    }),
  );
  await open("teams/FURIA");
  const alternate = page
    .locator('.roster-member img[src*="cdn-api.pandascore.co"]')
    .first();
  await alternate.waitFor({ timeout: 5000 });
  assert.ok(await alternate.evaluate((i) => i.naturalWidth === 100));
  await page.unroute(secondary);
  await page.setViewportSize({ width: 390, height: 844 });
  await open("teams/B8");
  await page
    .locator(".roster-member")
    .filter({ hasText: /npl/i })
    .first()
    .click({ timeout: 5000 });
  await page
    .locator(".appearances .match-row")
    .first()
    .waitFor({ timeout: 6000 });
  assert.equal(
    (await page.locator("main h1").innerText()).toLowerCase(),
    "npl",
  );
  assert.match(await page.locator(".appearances").innerText(), /B8 lineup/);
  await fits();
  checks.push(
    "Portrait failover, mobile roster links and confirmed player appearances",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open("system");
  // Exercise the real media slot with wide/tall/square original artwork dimensions.
  for (const [w, h] of [
    [100, 20],
    [20, 100],
    [100, 100],
  ]) {
    await page
      .locator(".crest")
      .first()
      .evaluate(
        (e, { w, h }) => {
          e.innerHTML = `<img alt="" src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="white"/></svg>`)}">`;
        },
        { w, h },
      );
    assert.equal(
      await page
        .locator(".crest")
        .first()
        .evaluate((e) => {
          const i = e.querySelector("img"),
            a = e.getBoundingClientRect(),
            b = i.getBoundingClientRect();
          const s = getComputedStyle(i);
          return (
            Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 0.6 &&
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 0.6 &&
            s.objectPosition === "50% 50%" &&
            s.objectFit === "contain"
          );
        }),
      true,
      "Logo slot centered for every aspect ratio",
    );
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const movement = await page
    .locator('[data-slot="button"]')
    .first()
    .evaluate((e) => getComputedStyle(e).transitionProperty);
  assert.equal(movement.includes("transform"), false);
  checks.push(
    "Wide/tall/square crest alignment; reduced-motion removes transforms",
  );
  for (const theme of ["dark", "light"]) {
    await open("");
    if (theme === "light")
      await page
        .getByRole("button", { name: "Switch to light appearance" })
        .click();
    await page.locator(".skip-link").focus();
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    assert.deepEqual(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
      [],
      `Landing accessibility ${theme}`,
    );
    await page.screenshot({
      path: `${output}/home-${theme}.png`,
      fullPage: true,
    });
  }
  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/RESULTS.json`,
    JSON.stringify(
      {
        checked_at_utc: new Date().toISOString(),
        checks,
        uncaught_errors: errors,
        external_requests: "blocked",
      },
      null,
      2,
    ),
  );
  console.log("PASS", checks.length, "design regression groups");
} finally {
  await browser?.close();
  server?.kill();
}
