import { canonicalUrl } from "./score.ts";
export { linksTxt, linksCsv } from "./export-txt.ts";

/** Every link ever returned, once. Keyed by GitHub's stable repo id so renames don't duplicate. */
export type Entry = { id: number; url: string; score: number; firstSeen: string };
export type Library = { entries: Entry[]; hopped: Record<string, string> };

export const EMPTY_LIBRARY: Library = { entries: [], hopped: {} };

/** Current browser store. Bumped so older scan history is dropped once on update. */
export const LIBRARY_KEY = "megLURE:library:v2";
/** Previous keys, deleted on load so a phone that already scanned starts fresh. */
export const OLD_LIBRARY_KEYS = ["megalodon-lure:library:v1"] as const;

type LibraryStorage = Pick<Storage, "getItem"> & Partial<Pick<Storage, "removeItem" | "setItem">>;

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

export function clearOldLibraryKeys(storage: Partial<Pick<Storage, "removeItem">> | undefined): void {
  if (!storage?.removeItem) return;
  for (const key of OLD_LIBRARY_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Private mode or a blocked store: ignore.
    }
  }
}

export function loadLibrary(storage: LibraryStorage | undefined = safeStorage()): Library {
  clearOldLibraryKeys(storage);
  try {
    const raw = storage?.getItem(LIBRARY_KEY);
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
    storage?.setItem(LIBRARY_KEY, JSON.stringify(lib));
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
