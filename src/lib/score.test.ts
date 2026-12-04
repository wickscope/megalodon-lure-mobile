import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCampaignBoost, canonicalUrl, isListed, scoreRepo, toRepo, type RawRepo } from "./score.ts";
import { addFinds, dedupeEntries, linksTxt, EMPTY_LIBRARY } from "./library.ts";
import { runScan } from "./sweep.functions.ts";

const NOW = Date.parse("2026-12-04T12:00:00Z");

function raw(over: Partial<RawRepo> = {}): RawRepo {
  return {
    id: 1,
    full_name: "carlos-lane-09/free-nitro-generator",
    name: "free-nitro-generator",
    html_url: "https://github.com/carlos-lane-09/free-nitro-generator",
    description: "Free Nitro generator, free download, no survey",
    created_at: "2026-11-20T00:00:00Z",
    pushed_at: "2026-11-20T01:00:00Z",
    size: 40,
    topics: ["nitro", "discord", "free", "generator", "gift"],
    license: null,
    stargazers_count: 0,
    forks_count: 0,
    open_issues_count: 0,
    owner: { login: "carlos-lane-09", type: "User" },
    ...over,
  };
}
const score = (over: Partial<RawRepo> = {}) => scoreRepo(toRepo(raw(over))!, NOW);

describe("scoring", () => {
  it("lists an obvious lure with zero stars", () => {
    const s = score();
    assert.equal(isListed(s), true);
  });
  it("stars never raise the score", () => {
    const quiet = score({ stargazers_count: 0 }).score;
    const pumped = score({ stargazers_count: 5000, forks_count: 400, open_issues_count: 50, license: { key: "mit" } });
    assert.ok(pumped.score <= quiet);
  });
  it("flags stars with no forks or issues as an anomaly", () => {
    const s = score({ stargazers_count: 300 });
    assert.ok(s.reasons.some((r) => /Star/.test(r)));
  });
  it("holds defensive repos", () => {
    assert.equal(isListed(score({ description: "Threat intel blocklist of token grabber domains" })), false);
  });
  it("drops forks and private repos", () => {
    assert.equal(toRepo(raw({ fork: true })), null);
    assert.equal(toRepo(raw({ private: true })), null);
  });
  it("boosts accounts with several lures", () => {
    const a = scoreRepo(toRepo(raw({ id: 1 }))!, NOW);
    const b = scoreRepo(toRepo(raw({ id: 2, name: "token-grabber-x", full_name: "carlos-lane-09/token-grabber-x", html_url: "https://github.com/carlos-lane-09/token-grabber-x", description: "token grabber" }))!, NOW);
    const [a2] = applyCampaignBoost([a, b]);
    assert.ok(a2.score > a.score);
  });
});

describe("dedupe", () => {
  it("canonicalises urls", () => {
    assert.equal(canonicalUrl("https://www.GitHub.com/Foo/Bar.git/"), "https://github.com/foo/bar");
  });
  it("collapses same id, renames and same canonical url", () => {
    const out = dedupeEntries([
      { id: 1, url: "https://github.com/Foo/Bar", score: 50, firstSeen: "a" },
      { id: 1, url: "https://github.com/foo/renamed", score: 60, firstSeen: "b" },
      { id: 2, url: "https://github.com/FOO/RENAMED", score: 55, firstSeen: "c" },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].url, "https://github.com/foo/renamed");
  });
  it("never re-adds links from past scans", () => {
    const first = addFinds(EMPTY_LIBRARY, [{ id: 1, url: "https://github.com/a/b", score: 50, firstSeen: "x" }]);
    const second = addFinds(first.library, [
      { id: 1, url: "https://github.com/A/B", score: 50, firstSeen: "y" },
      { id: 3, url: "https://github.com/c/d", score: 50, firstSeen: "y" },
    ]);
    assert.equal(second.added.length, 1);
    assert.equal(second.library.entries.length, 2);
  });
  it("txt has only links, one per line, no header, no repeats", () => {
    const txt = linksTxt([{ url: "https://github.com/a/b" }, { url: "https://github.com/A/B" }, { url: "https://github.com/c/d" }]);
    assert.equal(txt, "https://github.com/a/b\nhttps://github.com/c/d\n");
  });
});

describe("runScan", () => {
  it("slices, hops owners, dedupes within a scan, and survives a rate limit", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string) => {
      const q = new URL(input).searchParams.get("q")!;
      calls.push(q);
      const headers = new Headers({ "x-ratelimit-remaining": "9", "x-ratelimit-reset": String(Math.floor(NOW / 1000) + 60) });
      if (q.startsWith("user:")) {
        return new Response(JSON.stringify({ total_count: 1, items: [raw({ id: 9, name: "wallet-stealer-pro", full_name: "carlos-lane-09/wallet-stealer-pro", html_url: "https://github.com/carlos-lane-09/wallet-stealer-pro", description: "wallet stealer" })] }), { status: 200, headers });
      }
      if (q.includes("nitro")) {
        return new Response(JSON.stringify({ total_count: 2, items: [raw(), raw({ html_url: "https://github.com/Carlos-Lane-09/Free-Nitro-Generator" })] }), { status: 200, headers });
      }
      return new Response(JSON.stringify({ total_count: 0, items: [] }), { status: 200, headers });
    }) as unknown as typeof fetch;
    const res = await runScan(EMPTY_LIBRARY, { fetchImpl, sleep: async () => {}, now: () => NOW });
    assert.equal(res.library.entries.length, 2);
    assert.ok(calls.some((q) => q.startsWith("user:carlos-lane-09")));
    assert.ok(calls.every((q) => q.startsWith("user:") || /created:\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}/.test(q)));
    const again = await runScan(res.library, { fetchImpl, sleep: async () => {}, now: () => NOW });
    assert.equal(again.added.length, 0);
    assert.equal(again.library.entries.length, 2);
  });
  it("returns a partial result with a note when rate limited", async () => {
    const fetchImpl = (async () =>
      new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(NOW / 1000) + 3600) } })) as unknown as typeof fetch;
    const res = await runScan(EMPTY_LIBRARY, { fetchImpl, sleep: async () => {}, now: () => NOW });
    assert.match(res.note ?? "", /limit/);
  });
});
