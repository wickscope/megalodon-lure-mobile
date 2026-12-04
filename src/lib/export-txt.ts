import { canonicalUrl } from "./score.ts";

/** The export: links only, one per row, no header, no other columns. */
export function linksCsv(entries: { url: string }[]): string {
  const seen = new Set<string>();
  const rows: string[] = [];
  for (const e of entries) {
    const url = canonicalUrl(e.url);
    if (seen.has(url)) continue;
    seen.add(url);
    rows.push(url);
  }
  return rows.length ? `${rows.join("\n")}\n` : "";
}
