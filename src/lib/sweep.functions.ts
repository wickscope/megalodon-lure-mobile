/**
 * The scan. It runs in the browser against GitHub's public search API with no
 * token (so no secret can ever ship in this app) and stays inside the
 * unauthenticated limit of about 10 searches a minute by reading GitHub's
 * rate-limit headers and waiting when they say to.
 *
 * How it finds repos without leaning on stars:
 *  1. Date slicing. GitHub search returns at most 1,000 hits per query, so each
 *     lure family is searched over the last 30 days of `created:` dates and any
 *     slice that comes back full is bisected into narrower slices.
 *  2. Owner hop. Lure farms publish many repos from one account, so the owners of
 *     the best hits get one `user:` search to pull in their siblings.
 *  3. Weak-signal scoring (see score.ts): repo shape, push pattern, engagement
 *     anomalies and campaign overlap. Stars never count in a repo's favour.
 */
import { LURE_FAMILIES as FAMILIES } from "./presets.ts";
import { addFinds, type Entry, type Library } from "./library.ts";
import { applyCampaignBoost, isListed, scoreRepo, toRepo, type RawRepo, type ScoredRepo } from "./score.ts";

const WINDOW_DAYS = 30;
const MAX_SLICE_CALLS = 20;
const MAX_OWNER_HOPS = 5;
const OWNER_HOP_TTL_MS = 7 * 86_400_000;
const PER_PAGE = 100;
const DAY = 86_400_000;

export type Progress = { phase: string; done: number; total: number; note?: string };

export type ScanDeps = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
};

export type ScanResult = {
  library: Library;
  added: Entry[];
  scanned: number;
  note: string | null;
};

type Page = { items: RawRepo[]; total: number };
class LimitError extends Error {
  resetAt: number | null;
  constructor(resetAt: number | null) {
    super("GitHub rate limit reached");
    this.resetAt = resetAt;
  }
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function runScan(known: Library, deps: ScanDeps = {}): Promise<ScanResult> {
  const doFetch = deps.fetchImpl ?? fetch.bind(globalThis);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const report = deps.onProgress ?? (() => {});

  let remaining: number | null = null;
  let resetAt: number | null = null;
  let calls = 0;
  let note: string | null = null;

  async function search(q: string): Promise<Page> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (deps.signal?.aborted) throw new Error("Scan cancelled");
      if (remaining !== null && remaining <= 0 && resetAt) {
        const wait = Math.min(65_000, Math.max(1_000, resetAt * 1000 - now() + 1_000));
        report({ phase: "Waiting on GitHub's rate limit", done: calls, total: calls, note: `${Math.ceil(wait / 1000)}s` });
        await sleep(wait);
        remaining = null;
      }
      const url = new URL("https://api.github.com/search/repositories");
      url.searchParams.set("q", q);
      url.searchParams.set("sort", "updated");
      url.searchParams.set("order", "desc");
      url.searchParams.set("per_page", String(PER_PAGE));
      const res = await doFetch(url.toString(), {
        headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        signal: deps.signal,
      });
      calls += 1;
      const rem = res.headers.get("x-ratelimit-remaining");
      const rst = res.headers.get("x-ratelimit-reset");
      remaining = rem === null ? remaining : Number(rem);
      resetAt = rst === null ? resetAt : Number(rst);
      if (res.status === 403 || res.status === 429) {
        if (attempt === 0 && resetAt && resetAt * 1000 - now() < 70_000) {
          remaining = 0;
          continue;
        }
        throw new LimitError(resetAt);
      }
      if (!res.ok) throw new Error(`GitHub search failed (${res.status}).`);
      const body = (await res.json()) as { items?: RawRepo[]; total_count?: number };
      return { items: body.items ?? [], total: body.total_count ?? 0 };
    }
    throw new LimitError(resetAt);
  }

  const raw = new Map<number, RawRepo>();
  const collect = (items: RawRepo[]) => {
    for (const item of items) if (item && typeof item.id === "number" && !raw.has(item.id)) raw.set(item.id, item);
  };

  try {
    // Phase 1: date slices, bisecting any slice that returns more than one page.
    const end = now();
    const queue: { family: string; from: number; to: number }[] = FAMILIES.map((family) => ({
      family,
      from: end - WINDOW_DAYS * DAY,
      to: end,
    }));
    let sliceCalls = 0;
    while (queue.length && sliceCalls < MAX_SLICE_CALLS) {
      const slice = queue.shift()!;
      sliceCalls += 1;
      report({ phase: "Scanning", done: sliceCalls, total: Math.min(MAX_SLICE_CALLS, sliceCalls + queue.length) });
      const page = await search(
        `${slice.family} created:${day(slice.from)}..${day(slice.to)} fork:false archived:false`,
      );
      collect(page.items);
      const span = slice.to - slice.from;
      if (page.total > PER_PAGE && span > 2 * DAY) {
        const mid = slice.from + Math.floor(span / 2);
        queue.push({ family: slice.family, from: slice.from, to: mid - DAY }, { family: slice.family, from: mid, to: slice.to });
      }
    }

    // Phase 2: hop to the owners of the best hits to find their sibling repos.
    const firstPass = applyCampaignBoost([...raw.values()].map(toRepo).filter((r) => r !== null).map((r) => scoreRepo(r, now())));
    const owners: string[] = [];
    for (const repo of firstPass.filter(isListed).sort((a, b) => b.score - a.score)) {
      const key = repo.owner.toLowerCase();
      const last = known.hopped[key] ? Date.parse(known.hopped[key]) : 0;
      if (now() - last < OWNER_HOP_TTL_MS || owners.includes(key)) continue;
      owners.push(key);
      if (owners.length >= MAX_OWNER_HOPS) break;
    }
    const hopped = { ...known.hopped };
    for (let i = 0; i < owners.length; i++) {
      report({ phase: "Following accounts", done: i + 1, total: owners.length });
      const page = await search(`user:${owners[i]} fork:false archived:false`);
      collect(page.items);
      hopped[owners[i]] = new Date(now()).toISOString();
    }
    known = { ...known, hopped };
  } catch (error) {
    if (error instanceof LimitError) {
      const at = error.resetAt ? new Date(error.resetAt * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "a minute";
      note = `GitHub's free search limit was reached, so this scan is partial. Run it again after ${at}.`;
    } else if (error instanceof Error && error.message === "Scan cancelled") {
      note = "Scan cancelled.";
    } else if (raw.size === 0) {
      throw error;
    } else {
      note = "GitHub stopped answering partway, so this scan is partial.";
    }
  }

  // Score, dedupe (by repo id and canonical URL) and keep only what is new.
  const scored: ScoredRepo[] = applyCampaignBoost(
    [...raw.values()].map(toRepo).filter((r) => r !== null).map((r) => scoreRepo(r, now())),
  ).filter(isListed);
  const stamp = new Date(now()).toISOString();
  const finds: Entry[] = scored
    .sort((a, b) => b.score - a.score)
    .map((r) => ({ id: r.id, url: r.url, score: r.score, firstSeen: stamp }));
  const { library, added } = addFinds(known, finds);
  return { library, added, scanned: raw.size, note };
}
