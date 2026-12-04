/**
 * Scoring for "lure" repositories: public repos that bait people into running
 * something (fake Nitro generators, keygens, stealers, cheat "executors",
 * package typosquats).
 *
 * Star count is NEVER a positive signal here. Stars are cheap to buy, so they
 * only matter as an anomaly (lots of stars, no forks, no issues, brand-new
 * repo). Everything is derived from search metadata; nothing is downloaded or
 * executed.
 */

export const LISTED_MIN = 45;

export type RawRepo = {
  id: number;
  full_name?: string;
  name?: string;
  html_url?: string;
  description?: string | null;
  fork?: boolean;
  private?: boolean;
  archived?: boolean;
  disabled?: boolean;
  created_at?: string;
  pushed_at?: string;
  size?: number;
  topics?: string[];
  license?: unknown;
  has_issues?: boolean;
  homepage?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  owner?: { login?: string; type?: string };
};

export type Repo = {
  id: number;
  url: string;
  fullName: string;
  repoName: string;
  owner: string;
  description: string;
  createdAt: string;
  pushedAt: string;
  sizeKb: number;
  topics: string[];
  licensed: boolean;
  hasIssues: boolean;
  stars: number;
  forks: number;
  issues: number;
};

export type ScoredRepo = Repo & { score: number; strong: boolean; reasons: string[] };

/** One canonical form per repo: lowercase owner/name on github.com, no .git, no trailing slash. */
export function canonicalUrl(input: string): string {
  const match = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+)\/([^/\s?#]+)/i.exec(input.trim());
  if (!match) return input.trim().toLowerCase();
  const owner = match[1].toLowerCase();
  const name = match[2].replace(/\.git$/i, "").toLowerCase();
  return `https://github.com/${owner}/${name}`;
}

/** Returns null for anything that is not a usable public, non-fork repo. */
export function toRepo(raw: RawRepo): Repo | null {
  if (!raw || typeof raw.id !== "number") return null;
  if (!raw.full_name || !raw.html_url || !raw.name || !raw.owner?.login) return null;
  if (raw.fork || raw.private || raw.archived || raw.disabled) return null;
  return {
    id: raw.id,
    url: canonicalUrl(raw.html_url),
    fullName: raw.full_name,
    repoName: raw.name,
    owner: raw.owner.login,
    description: raw.description ?? "",
    createdAt: raw.created_at ?? "",
    pushedAt: raw.pushed_at ?? "",
    sizeKb: raw.size ?? 0,
    topics: raw.topics ?? [],
    licensed: Boolean(raw.license),
    hasIssues: raw.has_issues !== false,
    stars: raw.stargazers_count ?? 0,
    forks: raw.forks_count ?? 0,
    issues: raw.open_issues_count ?? 0,
  };
}

const HOLD_RE =
  /threat intel|threat intelligence|blocklist|malware analysis|\byara\b|coursework|assignment|\blecture\b|\bthesis\b|password[- ]auditing|\bctf\b|write-?up|community guide|watchdog|am i hacked|\bcheckup\b|\bdefensive\b|segmentation|\bdetector\b|for learning only|hash[- ]cracking|educational purposes only/i;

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
  /premium|unlock|portable|standalone|\bbundle\b|plugin suite|no survey|full version|pre-?activated|license key|\bcracked\b|setup installer|no key\b|free external|free download|latest version|working 20\d\d/i;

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

function typoHit(repoName: string): boolean {
  const name = repoName.toLowerCase();
  if (TYPOS.has(name)) return true;
  for (const typo of TYPOS) {
    if (name === `${typo}-py` || name === `python-${typo}` || name === `py-${typo}`) return true;
  }
  return false;
}

const DAY = 86_400_000;

export function scoreRepo(repo: Repo, now = Date.now()): ScoredRepo {
  const text = `${repo.repoName}\n${repo.description}`;
  const reasons: string[] = [];
  const done = (score: number, strong: boolean): ScoredRepo => ({ ...repo, score, strong, reasons });

  if (HOLD_RE.test(text)) return done(0, false);

  const hits = PHRASES.filter((p) => p.re.test(text))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2);
  let score = 0;
  for (const hit of hits) {
    score += hit.weight;
    reasons.push(hit.label);
  }
  if (hits.length > 0 && PHRASES.some((p) => p.re.test(repo.repoName))) {
    score += 10;
    reasons.push("Phrase is in the repo name");
  }

  const typo = typoHit(repo.repoName);
  if (typo) {
    score += 50;
    reasons.push("Name is a known package typosquat");
  }

  const brand = BRAND_RE.test(text) && /\bkeygen\b|\bactivator\b|\bcrack/i.test(text);
  if (brand) {
    score += 28;
    reasons.push("Names a commercial product");
  }

  const executorName = /executor/i.test(repo.repoName);
  const strong = typo || brand || executorName || hits.some((h) => h.weight >= 25);

  if (COMMERCIAL_RE.test(text) && (hits.length > 0 || brand || executorName)) {
    score += 16;
    reasons.push("Install or giveaway wording");
  }

  if (!strong) return done(Math.min(score, 34), false);

  // Throwaway-style account name, e.g. carlos-lane-09
  if (/^[a-z]+(?:-[a-z]+){1,2}-?\d{2,}$/.test(repo.owner)) {
    score += 12;
    reasons.push("Throwaway-style owner name");
  }

  // Engagement anomalies. Stars are only ever evidence of pumping, never of quality.
  const created = Date.parse(repo.createdAt);
  const pushed = Date.parse(repo.pushedAt);
  const ageDays = Number.isFinite(created) ? Math.max(0.25, (now - created) / DAY) : 30;
  if (repo.stars >= 30 && repo.stars / ageDays >= 8) {
    score += 12;
    reasons.push("Star spike on a new repo");
  } else if (repo.stars >= 10 && repo.forks <= 1 && repo.issues === 0) {
    score += 14;
    reasons.push("Stars with no forks or issues");
  }

  // Shape of the repo: a lure is usually a README plus a download link.
  if (repo.sizeKb <= 300) {
    score += 8;
    reasons.push("Tiny repo, payload likely lives in releases");
  }
  if (Number.isFinite(created) && Number.isFinite(pushed) && pushed - created < 3 * DAY && now - pushed > 5 * DAY) {
    score += 6;
    reasons.push("Pushed once, then abandoned");
  }
  if (!repo.licensed && repo.topics.length >= 5) {
    score += 6;
    reasons.push("Keyword-stuffed topics, no license");
  }
  if (!repo.hasIssues) {
    score += 6;
    reasons.push("Issues switched off");
  }

  // Organic engagement (real forks AND real issues AND a license) argues for a legitimate project.
  if (repo.forks >= 20 && repo.issues >= 5 && repo.licensed) {
    score -= 30;
    reasons.push("Organic fork and issue activity");
  }

  return done(Math.max(0, score), true);
}

function normName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Campaign signal: lures are mass-produced. Several hits from one account, the
 * same repo name under different accounts, or a copy-pasted blurb are each
 * strong evidence. Boosts only apply to repos that already matched a lure phrase.
 */
export function applyCampaignBoost(repos: ScoredRepo[]): ScoredRepo[] {
  const strong = repos.filter((r) => r.strong);
  const owners = new Map<string, number>();
  const names = new Map<string, Set<string>>();
  const blurbs = new Map<string, Set<string>>();
  for (const r of strong) {
    owners.set(r.owner.toLowerCase(), (owners.get(r.owner.toLowerCase()) ?? 0) + 1);
    const n = normName(r.repoName);
    if (n.length >= 6) (names.get(n) ?? names.set(n, new Set()).get(n)!).add(r.owner.toLowerCase());
    const b = normText(r.description);
    if (b.length >= 30) (blurbs.get(b) ?? blurbs.set(b, new Set()).get(b)!).add(r.owner.toLowerCase());
  }
  return repos.map((r) => {
    if (!r.strong) return r;
    let boost = 0;
    const reasons = [...r.reasons];
    if ((owners.get(r.owner.toLowerCase()) ?? 0) >= 2) {
      boost += 12;
      reasons.push("Several lures from one account");
    }
    if ((names.get(normName(r.repoName))?.size ?? 0) >= 2) {
      boost += 10;
      reasons.push("Same repo name under other accounts");
    }
    if ((blurbs.get(normText(r.description))?.size ?? 0) >= 2) {
      boost += 10;
      reasons.push("Copy-pasted description");
    }
    return boost ? { ...r, score: r.score + boost, reasons } : r;
  });
}

export function isListed(repo: ScoredRepo): boolean {
  return repo.strong && repo.score >= LISTED_MIN;
}
