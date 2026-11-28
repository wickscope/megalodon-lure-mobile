export const PRESET_IDS = ["nitro", "keygen", "stealer", "executor", "typo"] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export type Preset = {
  id: PresetId;
  label: string;
  detail: string;
  /** Server-only search fragment. Callers must not pass this through from the browser. */
  query: string;
};

export const PRESETS: readonly Preset[] = [
  {
    id: "nitro",
    label: "Nitro clones",
    detail: "Discord Nitro giveaways and “premium desktop” bundles.",
    query: '"discord nitro" OR "nitro generator" OR "free nitro" in:name,description',
  },
  {
    id: "keygen",
    label: "Keygen lures",
    detail: "Repos whose names look like product keygens or activators.",
    query: "keygen in:name OR activator in:name",
  },
  {
    id: "stealer",
    label: "Stealer names",
    detail: "Token grabbers, wallet stealers, password stealers, drainers.",
    query:
      '"token grabber" OR "wallet stealer" OR "crypto drainer" OR "password stealer" in:name,description',
  },
  {
    id: "executor",
    label: "Cheat drops",
    detail: "Roblox executors, undetected cheats, Free Fire hack lures.",
    query: '"roblox executor" OR "undetected cheat" OR "free fire hack" in:name',
  },
  {
    id: "typo",
    label: "Typosquat names",
    detail: "Repo name is exactly a known misspelling of a popular package.",
    query: "reqeusts OR requets OR colourama OR lodahs OR pyymal OR beautifulsoupp in:name",
  },
];

export const WINDOWS = [30, 90, 180] as const;
export type WindowDays = (typeof WINDOWS)[number];

export const PAGE_SIZES = [10, 20] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export function presetById(id: PresetId): Preset {
  const found = PRESETS.find((preset) => preset.id === id);
  if (!found) throw new Error(`Unknown preset ${id}`);
  return found;
}
