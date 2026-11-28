import type { PresetId } from "./presets.ts";

export const REVIEW_MIN = 65;
export const LEAD_MIN = 45;

export type Tier = "review" | "lead" | "held" | "discard";

export type Reason = {
  label: string;
  weight: number;
};

export type RepoInput = {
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

export type ScoredRepo = RepoInput & {
  score: number;
  tier: Tier;
  reasons: Reason[];
};

export type Cluster = {
  id: string;
  title: string;
  detail: string;
  fullNames: string[];
};

const HOLD_RE =
  /threat intel|threat intelligence|blocklist|malware analysis|\byara\b|coursework|assignment|\blecture\b|\bthesis\b|password[- ]auditing|\bctf\b|write-?up|community guide|watchdog|am i hacked|\bcheckup\b|\bdefensive\b|segmentation|\bdetector\b|for learning only|hash[- ]cracking/i;

const PHRASES: { re: RegExp; weight: number; label: string }[] = [
  { re: /nitro[\s_-]*generator/i, weight: 36, label: "Nitro generator lure" },
  { re: /free[\s_-]*nitro/i, weight: 32, label: "Free Nitro lure" },
  { re: /discord[\s_-]*nitro/i, weight: 26, label: "Discord Nitro impersonation" },
  { re: /token[\s_-]*grabber/i, weight: 40, label: "Token grabber" },
  { re: /wallet[\s_-]*stealer/i, weight: 40, label: "Wallet stealer" },
  { re: /crypto[\s_-]*drainer/i, weight: 40, label: "Crypto drainer" },
  { re: /password[\s_-]*stealer/i, weight: 40, label: "Password stealer" },
  { re: /discord[\s_-]*token/i, weight: 28, label: "Discord token lure" },
  { re: /roblox[\s_-]*executor/i, weight: 28, label: "Roblox executor drop" },
  { re: /undetected[\s_-]*cheat/i, weight: 36, label: "Undetected cheat lure" },
  { re: /free[\s_-]*fire[\s_-]*hack/i, weight: 32, label: "Free Fire hack lure" },
  { re: /\bkeygen\b|\bactivator\b/i, weight: 12, label: "Keygen or activator" },
];

const BRAND_RE =
  /\b(adobe|autocad|camtasia|photoshop|premiere pro|filmora|capcut|internet download manager|\bidm\b|microsoft office|netflix|spotify|vegas pro|corel|sketchup|matlab)\b/i;

const COMMERCIAL_RE =
  /premium|unlock|portable|standalone|\bbundle\b|plugin suite|no survey|full version|pre-?activated|license key|\bcracked\b|setup installer|no key\b|free external/i;

const TYPOS = new Set([
  "reqeusts",
  "requets",
  "requessts",
  "colourama",
  "coloramaa",
  "lodahs",
  "pyymal",
  "beautifulsoupp",
  "numpyy",
  "reqests",
]);

const STOP = new Set([
  "with",
  "from",
  "that",
  "this",
  "your",
  "have",
  "will",
  "full",
  "version",
  "desktop",
  "windows",
  "discord",
  "nitro",
  "setup",
  "premium",
  "classic",
  "mode",
  "into",
]);

function typoHit(repoName: string): boolean {
  const name = repoName.toLowerCase();
  if (TYPOS.has(name)) return true;
  for (const typo of TYPOS) {
    if (name === `${typo}-py` || name === `python-${typo}` || name === `py-${typo}`) return true;
  }
  return false;
}

function finish(repo: RepoInput, score: number, reasons: Reason[], tier: Tier): ScoredRepo {
  return { ...repo, score, reasons, tier };
}

export function scoreRepo(repo: RepoInput, now = Date.now()): ScoredRepo {
  const text = `${repo.repoName}\n${repo.description}`;
  const reasons: Reason[] = [];

  if (HOLD_RE.test(text)) {
    return finish(repo, 0, [{ label: "Looks defensive, academic, or a write-up", weight: 0 }], "held");
  }

  const phraseHits = PHRASES.filter((phrase) => phrase.re.test(text))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2);

  for (const phrase of phraseHits) {
    reasons.push({ label: phrase.label, weight: phrase.weight });
  }

  let score = phraseHits.reduce((sum, phrase) => sum + phrase.weight, 0);

  const phraseInName = PHRASES.some((phrase) => phrase.re.test(repo.repoName));
  if (phraseInName && phraseHits.length > 0) {
    score += 10;
    reasons.push({ label: "Phrase is in the repo name", weight: 10 });
  }

  const typo = typoHit(repo.repoName);
  if (typo) {
    score += 50;
    reasons.push({ label: "Name is a known package typosquat", weight: 50 });
  }

  const brand =
    BRAND_RE.test(text) && /\bkeygen\b|\bactivator\b|\bcrack/i.test(text);
  if (brand) {
    score += 28;
    reasons.push({ label: "Names a commercial product", weight: 28 });
  }

  const executorName = /executor/i.test(repo.repoName);
  const strong =
    typo ||
    brand ||
    executorName ||
    phraseHits.some((phrase) => phrase.weight >= 25);

  if (COMMERCIAL_RE.test(text) && (phraseHits.length > 0 || brand || executorName)) {
    score += 16;
    reasons.push({ label: "Install or giveaway wording", weight: 16 });
  }

  if (strong && /^[a-z]+(?:-[a-z]+){1,2}-\d{2}$/.test(repo.owner)) {
    score += 12;
    reasons.push({ label: "Throwaway-style owner name", weight: 12 });
  }

  if (strong) {
    const created = Date.parse(repo.createdAt);
    const ageDays = Number.isFinite(created)
      ? Math.max(0.25, (now - created) / 86_400_000)
      : 30;
    const spiked = repo.stars >= 30 && repo.stars / ageDays >= 8;
    const starved = repo.stars >= 20 && repo.forks <= 1 && repo.issues === 0;
    if (spiked) {
      score += 12;
      reasons.push({ label: "Star spike on a new repo", weight: 12 });
    } else if (starved) {
      score += 14;
      reasons.push({ label: "Stars with no forks or issues", weight: 14 });
    }
  }

  if (!strong && score > 34) score = 34;

  if (score <= 0) {
    return finish(repo, 0, [{ label: "No high-precision phrase", weight: 0 }], "discard");
  }

  const tier: Tier = score >= REVIEW_MIN ? "review" : score >= LEAD_MIN ? "lead" : "held";
  return finish(repo, score, reasons, tier);
}

function wordSet(description: string): Set<string> {
  return new Set(
    description
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 3 && !STOP.has(word) && !/^\d+$/.test(word)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const word of a) if (b.has(word)) inter += 1;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function isListed(repo: ScoredRepo): boolean {
  return repo.tier === "review" || repo.tier === "lead";
}

export function buildClusters(repos: ScoredRepo[]): Cluster[] {
  const leads = repos.filter(isListed);
  const clusters: Cluster[] = [];

  const byOwner = new Map<string, ScoredRepo[]>();
  for (const repo of leads) {
    const group = byOwner.get(repo.owner) ?? [];
    group.push(repo);
    byOwner.set(repo.owner, group);
  }
  for (const [owner, group] of byOwner) {
    if (group.length < 2) continue;
    clusters.push({
      id: `owner-${owner}`,
      title: `Same owner · ${owner}`,
      detail: `${group.length} leads from one account`,
      fullNames: group.map((repo) => repo.fullName),
    });
  }

  const byStars = new Map<number, ScoredRepo[]>();
  for (const repo of leads) {
    if (repo.stars < 20) continue;
    const group = byStars.get(repo.stars) ?? [];
    group.push(repo);
    byStars.set(repo.stars, group);
  }
  for (const [stars, group] of byStars) {
    if (group.length < 3) continue;
    clusters.push({
      id: `stars-${stars}`,
      title: `Shared star count · ${stars}`,
      detail: `${group.length} leads with the same star count`,
      fullNames: group.map((repo) => repo.fullName),
    });
  }

  const candidates = leads.filter((repo) => wordSet(repo.description).size >= 3);
  const used = new Set<string>();
  let copyIndex = 1;
  for (const seed of candidates) {
    if (used.has(seed.fullName)) continue;
    const seedWords = wordSet(seed.description);
    const group = [seed];
    for (const other of candidates) {
      if (other.fullName === seed.fullName || used.has(other.fullName)) continue;
      if (jaccard(seedWords, wordSet(other.description)) >= 0.5) group.push(other);
    }
    if (group.length < 2) continue;
    for (const repo of group) used.add(repo.fullName);
    clusters.push({
      id: `copy-${copyIndex}`,
      title: "Copied blurb",
      detail: `${group.length} leads share a description`,
      fullNames: group.map((repo) => repo.fullName),
    });
    copyIndex += 1;
  }

  return clusters;
}
