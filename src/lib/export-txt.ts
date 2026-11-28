import type { Cluster, ScoredRepo } from "./score.ts";
import { isListed } from "./score.ts";

function header(title: string, when: string, windowDays: number): string {
  return [
    `# ${title}`,
    `# ${when}`,
    `# Window: last ${windowDays} days`,
    "# Review leads from public GitHub search. Not confirmed fraud.",
    "# Report real campaigns: https://github.com/contact/report-abuse",
    "#",
  ].join("\n");
}

function urls(repos: ScoredRepo[]): string {
  if (repos.length === 0) return "# (none this batch)\n";
  return `${repos.map((repo) => repo.url).join("\n")}\n`;
}

export function reviewFile(repos: ScoredRepo[], when: string, windowDays: number): string {
  const listed = repos.filter((repo) => repo.tier === "review");
  return `${header("review-first.txt", when, windowDays)}\n${urls(listed)}`;
}

export function leadsFile(repos: ScoredRepo[], when: string, windowDays: number): string {
  const listed = repos.filter(isListed);
  return `${header("all-leads.txt", when, windowDays)}\n${urls(listed)}`;
}

export function clustersFile(
  repos: ScoredRepo[],
  clusters: Cluster[],
  when: string,
  windowDays: number,
): string {
  const byName = new Map(repos.map((repo) => [repo.fullName, repo]));
  const lines = [header("clusters.txt", when, windowDays)];
  const clustered = new Set<string>();

  if (clusters.length === 0) {
    lines.push("# (no campaign-shaped groups this batch)");
  }

  for (const cluster of clusters) {
    lines.push(`# ${cluster.title} — ${cluster.detail}`);
    for (const name of cluster.fullNames) {
      const repo = byName.get(name);
      if (!repo) continue;
      clustered.add(name);
      lines.push(repo.url);
    }
    lines.push("#");
  }

  const singles = repos.filter(isListed).filter((repo) => !clustered.has(repo.fullName));
  lines.push("# Ungrouped leads");
  if (singles.length === 0) lines.push("# (none)");
  for (const repo of singles) lines.push(repo.url);

  return `${lines.join("\n")}\n`;
}
