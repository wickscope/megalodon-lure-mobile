import { createServerFn } from "@tanstack/react-start";
import { presetById, PRESET_IDS, type PageSize, type PresetId, type WindowDays } from "./presets.ts";
import { buildClusters, scoreRepo, type ScoredRepo } from "./score.ts";

export type PresetStat = {
  id: PresetId;
  indexed: number;
  taken: number;
};

export type SweepError = {
  id: PresetId;
  message: string;
};

export type SweepRate = {
  remaining: number | null;
  limit: number | null;
  reset: number | null;
};

export type SweepResult = {
  ranAt: string;
  windowDays: WindowDays;
  scanned: number;
  discarded: number;
  rate: SweepRate;
  presetStats: PresetStat[];
  errors: SweepError[];
  repos: ScoredRepo[];
  clusters: ReturnType<typeof buildClusters>;
};

type GhRepo = {
  full_name?: string;
  name?: string;
  html_url?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  created_at?: string;
  owner?: { login?: string };
  private?: boolean;
  archived?: boolean;
  disabled?: boolean;
};

const EMPTY_RATE: SweepRate = { remaining: null, limit: null, reset: null };

function asPresetId(value: string): PresetId | null {
  return PRESET_IDS.find((id) => id === value) ?? null;
}

function parseInput(data: unknown): {
  presets: PresetId[];
  windowDays: WindowDays;
  perPreset: PageSize;
  extra: string;
  token?: string;
} {
  if (!data || typeof data !== "object") throw new Error("Missing sweep settings.");
  const raw = data as Record<string, unknown>;

  if (!Array.isArray(raw.presets) || raw.presets.length === 0) {
    throw new Error("Pick at least one batch.");
  }
  const presets: PresetId[] = [];
  for (const value of raw.presets) {
    if (typeof value !== "string") throw new Error("Unknown batch.");
    const id = asPresetId(value);
    if (!id || presets.includes(id)) throw new Error("Unknown batch.");
    presets.push(id);
  }

  const windowDays = raw.windowDays;
  if (windowDays !== 30 && windowDays !== 90 && windowDays !== 180) {
    throw new Error("Window must be 30, 90, or 180 days.");
  }

  const perPreset = raw.perPreset;
  if (perPreset !== 10 && perPreset !== 20) throw new Error("Batch size must be 10 or 20.");

  const extraRaw = typeof raw.extra === "string" ? raw.extra.trim() : "";
  if (extraRaw.length > 60 || /[:/\\]/.test(extraRaw) || /["`]/.test(extraRaw)) {
    throw new Error("Extra phrase must be plain words, 60 characters or fewer.");
  }

  let token: string | undefined;
  if (typeof raw.token === "string" && raw.token.trim()) {
    token = raw.token.trim();
    if (token.length > 255 || !/^[A-Za-z0-9_]+$/.test(token)) {
      throw new Error("That token doesn't look usable. It is not stored.");
    }
  }

  return { presets, windowDays, perPreset, extra: extraRaw, token };
}

function headerNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function searchPreset(
  query: string,
  perPreset: number,
  token?: string,
): Promise<{ items: GhRepo[]; indexed: number; rate: SweepRate }> {
  const url = new URL("https://api.github.com/search/repositories");
  url.searchParams.set("q", query);
  url.searchParams.set("sort", "updated");
  url.searchParams.set("order", "desc");
  url.searchParams.set("per_page", String(perPreset));

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "megalodon-lure",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  const rate: SweepRate = {
    remaining: headerNumber(response.headers.get("x-ratelimit-remaining")),
    limit: headerNumber(response.headers.get("x-ratelimit-limit")),
    reset: headerNumber(response.headers.get("x-ratelimit-reset")),
  };

  let body: { message?: string; items?: GhRepo[]; total_count?: number } = {};
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = {};
  }

  if (!response.ok) {
    const message =
      typeof body.message === "string" ? body.message : `GitHub search failed (${response.status}).`;
    const error = new Error(message) as Error & { rate?: SweepRate; status?: number };
    error.rate = rate;
    error.status = response.status;
    throw error;
  }

  return { items: body.items ?? [], indexed: body.total_count ?? 0, rate };
}

export const runSweep = createServerFn({ method: "POST" })
  .validator(parseInput)
  .handler(async ({ data }): Promise<SweepResult> => {
    const since = new Date(Date.now() - data.windowDays * 86_400_000).toISOString().slice(0, 10);
    const extra = data.extra ? ` "${data.extra}"` : "";
    const merged = new Map<string, RepoDraft>();
    const presetStats: PresetStat[] = [];
    const errors: SweepError[] = [];
    let rate: SweepRate = EMPTY_RATE;

    for (const id of data.presets) {
      const preset = presetById(id);
      const query = `${preset.query}${extra} created:>${since} fork:false archived:false`;
      try {
        const page = await searchPreset(query, data.perPreset, data.token);
        rate = page.rate;
        presetStats.push({ id, indexed: page.indexed, taken: page.items.length });
        for (const item of page.items) {
          if (!item.full_name || !item.html_url || !item.name || !item.owner?.login) continue;
          if (item.private || item.archived || item.disabled) continue;
          const key = item.full_name.toLowerCase();
          const existing = merged.get(key);
          if (existing) {
            if (!existing.presetIds.includes(id)) existing.presetIds.push(id);
            continue;
          }
          merged.set(key, {
            fullName: item.full_name,
            repoName: item.name,
            url: item.html_url,
            description: item.description ?? "",
            stars: item.stargazers_count ?? 0,
            forks: item.forks_count ?? 0,
            issues: item.open_issues_count ?? 0,
            createdAt: item.created_at ?? "",
            owner: item.owner.login,
            presetIds: [id],
          });
        }
        if (page.rate.remaining === 0) {
          errors.push({
            id,
            message: "GitHub search quota is spent for this minute. Wait, or add a token, then run again.",
          });
          break;
        }
      } catch (error) {
        const status = typeof error === "object" && error && "status" in error ? error.status : undefined;
        const withRate = error as { rate?: SweepRate };
        if (withRate.rate) rate = withRate.rate;
        const message = error instanceof Error ? error.message : "Search failed.";
        errors.push({ id, message });
        if (status === 403 || status === 429) break;
      }
    }

    const scored = [...merged.values()].map((repo) => scoreRepo(repo));
    const discarded = scored.filter((repo) => repo.tier === "discard").length;
    const repos = scored
      .filter((repo) => repo.tier !== "discard")
      .sort((a, b) => b.score - a.score || b.stars - a.stars);

    return {
      ranAt: new Date().toISOString(),
      windowDays: data.windowDays,
      scanned: merged.size,
      discarded,
      rate,
      presetStats,
      errors,
      repos,
      clusters: buildClusters(repos),
    };
  });

type RepoDraft = {
  fullName: string;
  repoName: string;
  url: string;
  description: string;
  stars: number;
  forks: number;
  issues: number;
  createdAt: string;
  owner: string;
  presetIds: PresetId[];
};
