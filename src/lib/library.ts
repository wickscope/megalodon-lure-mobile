import { canonicalUrl } from "./score.ts";
export { linksCsv } from "./export-txt.ts";

/** Every link ever returned, once. Keyed by GitHub's stable repo id so renames don't duplicate. */
export type Entry = { id: number; url: string; score: number; firstSeen: string };
export type Library = { entries: Entry[]; hopped: Record<string, string> };

export const EMPTY_LIBRARY: Library = { entries: [], hopped: {} };
const KEY = "megalodon-lure:library:v1";

/** Collapse any duplicates by id and by canonical URL, keeping the earliest sighting. */
export function dedupeEntries(entries: Entry[]): Entry[] {
  const byId = new Map<number, Entry>();
  const byUrl = new Map<string, Entry>();
  const out: Entry[] = [];
  for (const e of entries) {
    const url = canonicalUrl(e.url);
    const seen = byId.get(e.id) ?? byUrl.get(url);
    if (seen) {
      // Follow renames: the same id under a newer URL updates the existing entry.
      if (seen.url !== url && byId.get(e.id) === seen) {
        byUrl.delete(seen.url);
        seen.url = url;
        byUrl.set(url, seen);
      }
      seen.score = Math.max(seen.score, e.score);
      continue;
    }
    const entry = { ...e, url };
    byId.set(entry.id, entry);
    byUrl.set(url, entry);
    out.push(entry);
  }
  return out;
}

/** Add new finds. Returns the new library and only the entries that were not already there. */
export function addFinds(lib: Library, finds: Entry[]): { library: Library; added: Entry[] } {
  const before = new Set(lib.entries.map((e) => e.id));
  const beforeUrls = new Set(lib.entries.map((e) => canonicalUrl(e.url)));
  const merged = dedupeEntries([...lib.entries, ...finds]);
  const added = merged.filter((e) => !before.has(e.id) && !beforeUrls.has(e.url));
  return { library: { ...lib, entries: merged }, added };
}

export function loadLibrary(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): Library {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return EMPTY_LIBRARY;
    const parsed = JSON.parse(raw) as Partial<Library>;
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries.filter((e): e is Entry => typeof e?.id === "number" && typeof e?.url === "string")
      : [];
    return { entries: dedupeEntries(entries), hopped: parsed.hopped && typeof parsed.hopped === "object" ? parsed.hopped : {} };
  } catch {
    return EMPTY_LIBRARY;
  }
}

export function saveLibrary(lib: Library, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(lib));
  } catch {
    // Private mode or a full disk: results still show for this visit.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
