#!/usr/bin/env node
// Refreshes the baked YEARLY snapshot in stats.js against Launch Library 2,
// using the same `count` queries the page itself runs live (attempts per
// calendar year, successes = same window + status=3).
//
// The public LL2 rate limit is ~15 requests/hour, so this only re-queries the
// last RECENT_YEARS complete years plus any complete year missing from the
// snapshot (older totals are settled history). Requests are sequential and
// spaced out. If anything fails or looks wrong, stats.js is left untouched
// and the process exits non-zero so the workflow run shows red.
//
// Usage: node scripts/refresh-stats.js [--dry-run]
// Env:   LL2_TOKEN — optional API token for authenticated (higher-limit) calls.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const STATS_PATH = path.join(__dirname, "..", "stats.js");
const API = "https://ll.thespacedevs.com/2.3.0/launches/?limit=1&";
const RECENT_YEARS = 3; // complete years to re-query every run
const REQUEST_GAP_MS = 1500;
const TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 3;
const DRY_RUN = process.argv.includes("--dry-run");

function fail(msg) {
  console.error("refresh-stats: ERROR — " + msg);
  console.error("refresh-stats: stats.js was NOT modified.");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function countOf(params) {
  const url = API + params;
  let lastErr;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const headers = { Accept: "application/json" };
      if (process.env.LL2_TOKEN) headers.Authorization = "Token " + process.env.LL2_TOKEN;
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (res.ok) {
        const body = await res.json();
        if (!Number.isInteger(body.count)) throw new Error("no integer `count` in response");
        return body.count;
      }
      lastErr = new Error("HTTP " + res.status);
      // 429 = throttled: a longer wait is the only cure; 4xx others won't improve
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < MAX_ATTEMPTS) await sleep(attempt * 20000);
  }
  throw new Error("LL2 query failed (" + params + "): " + lastErr.message);
}

async function fetchYear(year) {
  const window = `net__gte=${year}-01-01T00:00:00Z&net__lt=${year + 1}-01-01T00:00:00Z`;
  const attempts = await countOf(window);
  await sleep(REQUEST_GAP_MS);
  const successes = await countOf(window + "&status=3");
  await sleep(REQUEST_GAP_MS);
  return { year, attempts, successes };
}

function sane({ year, attempts, successes }) {
  return (
    Number.isInteger(attempts) && Number.isInteger(successes) &&
    attempts >= 10 && attempts <= 5000 &&
    successes > 0 && successes <= attempts &&
    year >= 2016
  );
}

async function main() {
  const src = fs.readFileSync(STATS_PATH, "utf8");

  const blockRe = /(const YEARLY = \[\n)([\s\S]*?)(\n {2}\];)/;
  const block = src.match(blockRe);
  if (!block) fail("could not locate the YEARLY block in stats.js");

  const entryRe = /\{ year: (\d{4}), attempts: (\d+),\s+successes: (\d+) \}/g;
  const years = [];
  for (let m; (m = entryRe.exec(block[2])); ) {
    years.push({ year: +m[1], attempts: +m[2], successes: +m[3] });
  }
  if (years.length < 5 || years[0].year !== 2016) {
    fail("parsed snapshot looks wrong (" + years.length + " entries, first year " + (years[0] && years[0].year) + ")");
  }
  for (let i = 1; i < years.length; i++) {
    if (years[i].year !== years[i - 1].year + 1) fail("snapshot years are not consecutive");
  }

  const lastComplete = new Date().getUTCFullYear() - 1;
  const lastInFile = years[years.length - 1].year;
  const toFetch = [];
  for (let y = Math.max(years[0].year, lastInFile - RECENT_YEARS + 1); y <= Math.min(lastInFile, lastComplete); y++) toFetch.push(y);
  for (let y = lastInFile + 1; y <= lastComplete; y++) toFetch.push(y);
  if (toFetch.length === 0) fail("nothing to refresh (snapshot already beyond last complete year?)");
  console.log("refresh-stats: querying LL2 for years " + toFetch.join(", ") + " (" + toFetch.length * 2 + " requests)");

  const fresh = [];
  for (const y of toFetch) {
    const row = await fetchYear(y);
    console.log(`  ${row.year}: attempts=${row.attempts} successes=${row.successes}`);
    fresh.push(row);
  }

  for (const row of fresh) {
    if (!sane(row)) fail("implausible data for " + row.year + ": " + JSON.stringify(row));
    const old = years.find((o) => o.year === row.year);
    if (old && Math.abs(row.attempts - old.attempts) > old.attempts * 0.2) {
      fail(`attempts for ${row.year} moved from ${old.attempts} to ${row.attempts} (>20%) — refusing to overwrite a settled year`);
    }
  }

  const merged = years.filter((o) => !fresh.some((n) => n.year === o.year)).concat(fresh);
  merged.sort((a, b) => a.year - b.year);
  if (merged.length < years.length) fail("merged snapshot has fewer years than before");

  const width = Math.max(...merged.map((d) => String(d.attempts).length)) + 1; // digits + comma
  const lines = merged.map((d, i) => {
    const attempts = (d.attempts + ",").padEnd(width + 1); // +1 = at least one space before `successes`
    return `    { year: ${d.year}, attempts: ${attempts}successes: ${d.successes} }${i < merged.length - 1 ? "," : ""}`;
  });

  const stamp = new Date().toISOString().slice(0, 7);
  let out = src.replace(blockRe, (_, open, _body, close) => open + lines.join("\n") + close);
  out = out.replace(/Curated snapshot \([^)]*\)/, "Curated snapshot (refreshed " + stamp + ")");
  if (!out.includes("refreshed " + stamp)) fail("could not update the snapshot date comment");

  if (out === src) {
    console.log("refresh-stats: no changes — snapshot already current.");
    return;
  }
  if (DRY_RUN) {
    console.log("refresh-stats: dry run — would write:\n" + lines.join("\n"));
    return;
  }

  fs.writeFileSync(STATS_PATH, out);
  const check = spawnSync(process.execPath, ["--check", STATS_PATH], { stdio: "inherit" });
  if (check.status !== 0) {
    fs.writeFileSync(STATS_PATH, src); // restore — never leave a broken file behind
    fail("rewritten stats.js failed `node --check`; original restored");
  }
  console.log("refresh-stats: stats.js updated (snapshot " + stamp + ").");
}

main().catch((e) => fail(e.message));
