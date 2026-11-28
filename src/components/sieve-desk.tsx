import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, Search, ShieldAlert } from "lucide-react";
import { clustersFile, leadsFile, reviewFile } from "@/lib/export-txt";
import { PRESETS, PRESET_IDS, type PageSize, type PresetId, type WindowDays } from "@/lib/presets";
import { isListed, type ScoredRepo } from "@/lib/score";
import { runSweep, type SweepResult } from "@/lib/sweep.functions";

type Filter = "all" | PresetId | `cluster:${string}`;

const DEFAULT_PRESETS: PresetId[] = ["nitro", "keygen", "stealer", "executor"];

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function formatReset(reset: number | null): string {
  if (!reset) return "";
  return new Date(reset * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function SieveDesk() {
  const sweep = useServerFn(runSweep);
  const [presets, setPresets] = useState<PresetId[]>(DEFAULT_PRESETS);
  const [windowDays, setWindowDays] = useState<WindowDays>(180);
  const [perPreset, setPerPreset] = useState<PageSize>(10);
  const [extra, setExtra] = useState("");
  const [token, setToken] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<SweepResult | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const listed = useMemo(() => result?.repos.filter(isListed) ?? [], [result]);
  const held = useMemo(
    () => result?.repos.filter((repo) => repo.tier === "held") ?? [],
    [result],
  );

  const shown = useMemo(() => {
    if (!result || filter === "all") return listed;
    if (filter.startsWith("cluster:")) {
      const cluster = result.clusters.find((item) => item.id === filter.slice("cluster:".length));
      const names = new Set(cluster?.fullNames ?? []);
      return listed.filter((repo) => names.has(repo.fullName));
    }
    if ((PRESET_IDS as readonly string[]).includes(filter)) {
      const id = filter as PresetId;
      return listed.filter((repo) => repo.presetIds.includes(id));
    }
    return listed;
  }, [filter, listed, result]);

  function togglePreset(id: PresetId) {
    setPresets((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return [...current, id];
    });
  }

  async function onRun() {
    setRunning(true);
    setError(null);
    setCopied(false);
    try {
      const next = await sweep({
        data: {
          presets,
          windowDays,
          perPreset,
          extra,
          token: token.trim() || undefined,
        },
      });
      setResult(next);
      setFilter("all");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sweep failed.");
    } finally {
      setRunning(false);
    }
  }

  function exportShown(kind: "review" | "leads" | "clusters") {
    if (!result) return;
    const when = result.ranAt;
    if (kind === "review") {
      download("review-first.txt", reviewFile(shown, when, result.windowDays));
      return;
    }
    if (kind === "leads") {
      download("all-leads.txt", leadsFile(shown, when, result.windowDays));
      return;
    }
    download(
      "clusters.txt",
      clustersFile(shown, result.clusters, when, result.windowDays),
    );
  }

  async function copyLinks() {
    const text = shown.map((repo) => repo.url).join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-display text-3xl leading-none tracking-tight text-primary sm:text-5xl">
              MEGALODON LURE
            </p>
            <p className="mt-2 text-sm text-muted">Batch desk for public GitHub review leads</p>
          </div>
          <p className="max-w-sm text-sm text-muted">
            Each run is one bounded sweep. Exports are <span className="text-fg">.txt</span> link lists, not
            verdicts.
          </p>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <section className="grid gap-4 sm:grid-cols-3">
          <article className="border border-border bg-surface p-4">
            <p className="text-sm text-primary">01</p>
            <h2 className="mt-2 font-display text-xl text-fg">Don’t filter on forks</h2>
            <p className="mt-2 text-sm text-muted">
              Quiet repos are mostly real. Fraud campaigns often buy stars. MEGALODON LURE starts from lure phrases,
              then keeps only the hits that still look like a lure.
            </p>
          </article>
          <article className="border border-border bg-surface p-4">
            <p className="text-sm text-primary">02</p>
            <h2 className="mt-2 font-display text-xl text-fg">Cluster, then read</h2>
            <p className="mt-2 text-sm text-muted">
              Shared star counts, one owner, or a copied blurb mark a campaign. Academic, detection, and
              write-up repos are held back.
            </p>
          </article>
          <article className="border border-border bg-surface p-4">
            <p className="text-sm text-primary">03</p>
            <h2 className="mt-2 font-display text-xl text-fg">Export the links</h2>
            <p className="mt-2 text-sm text-muted">
              Download review-first.txt, all-leads.txt, and clusters.txt. Report real campaigns to GitHub.
              Don’t harass the people behind the accounts.
            </p>
          </article>
        </section>

        <section className="border border-border bg-surface p-4 sm:p-6">
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="font-display text-2xl text-fg">Batches</h2>
              <p className="mt-1 text-sm text-muted">
                GitHub’s public search allows about 10 calls a minute from this server. A token raises that
                and is sent only with this run.
              </p>
            </div>

            <div className="grid gap-2">
              {PRESETS.map((preset) => {
                const on = presets.includes(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => togglePreset(preset.id)}
                    className={`flex min-h-11 items-start gap-3 border px-3 py-3 text-left ${
                      on ? "border-primary bg-bg" : "border-border bg-bg"
                    }`}
                  >
                    <span
                      className={`mt-1 size-3 shrink-0 ${on ? "bg-primary" : "border border-border"}`}
                      aria-hidden
                    />
                    <span>
                      <span className="block text-sm font-medium text-fg">{preset.label}</span>
                      <span className="mt-1 block text-sm text-muted">{preset.detail}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="min-w-0">
                <legend className="text-sm text-muted">Window</legend>
                <div className="mt-2 flex gap-2">
                  {([30, 90, 180] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={windowDays === days}
                      onClick={() => setWindowDays(days)}
                      className={`min-h-11 flex-1 border px-2 text-sm ${
                        windowDays === days
                          ? "border-primary bg-primary text-bg"
                          : "border-border bg-bg text-fg"
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="min-w-0">
                <legend className="text-sm text-muted">Repos read per batch</legend>
                <div className="mt-2 flex gap-2">
                  {([10, 20] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={perPreset === size}
                      onClick={() => setPerPreset(size)}
                      className={`min-h-11 flex-1 border px-2 text-sm ${
                        perPreset === size
                          ? "border-primary bg-primary text-bg"
                          : "border-border bg-bg text-fg"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>

            <label className="block text-sm text-muted">
              Extra phrase, optional
              <input
                value={extra}
                onChange={(event) => setExtra(event.target.value)}
                maxLength={60}
                placeholder="capcut"
                className="mt-2 min-h-11 w-full border border-border bg-bg px-3 text-base text-fg outline-none focus:border-primary"
              />
            </label>

            <details className="border border-border bg-bg px-3 py-2">
              <summary className="min-h-11 cursor-pointer text-sm text-fg">
                GitHub token, optional
              </summary>
              <label className="mt-2 block text-sm text-muted">
                Not saved. Public read is enough.
                <input
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-2 min-h-11 w-full border border-border bg-bg px-3 text-base text-fg outline-none focus:border-primary"
                />
              </label>
            </details>

            {error ? (
              <p role="alert" className="border border-primary bg-bg px-3 py-3 text-sm text-fg">
                {error}
              </p>
            ) : null}

            <button
              type="button"
              onClick={onRun}
              disabled={running || presets.length === 0}
              className="inline-flex min-h-11 items-center justify-center gap-2 bg-primary px-4 text-sm font-medium text-bg disabled:opacity-50"
            >
              <Search className="size-4" aria-hidden />
              {running ? "Sweeping…" : "Run batch"}
            </button>
          </div>
        </section>

        <section aria-busy={running} className="flex flex-col gap-4">
          {!result ? (
            <div className="border border-dashed border-border px-4 py-10 text-center">
              <ShieldAlert className="mx-auto size-6 text-primary" aria-hidden />
              <p className="mt-3 font-display text-2xl text-fg">No batch yet</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                A whole-GitHub scrape isn’t available here, and it would mostly name ordinary projects. Run a
                batch to get a short list you can actually read.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Read" value={String(result.scanned)} />
                <Stat label="Leads" value={String(listed.length)} />
                <Stat label="Review first" value={String(listed.filter((repo) => repo.tier === "review").length)} />
                <Stat label="Discarded" value={String(result.discarded)} />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <ExportButton label="review-first.txt" onClick={() => exportShown("review")} />
                <ExportButton label="all-leads.txt" onClick={() => exportShown("leads")} />
                <ExportButton label="clusters.txt" onClick={() => exportShown("clusters")} />
                <button
                  type="button"
                  onClick={copyLinks}
                  className="inline-flex min-h-11 items-center justify-center gap-2 border border-border bg-surface px-3 text-sm text-fg"
                >
                  <Copy className="size-4" aria-hidden />
                  {copied ? "Copied" : "Copy links"}
                </button>
              </div>

              <p className="text-sm text-muted">
                {result.rate.limit != null
                  ? `Search quota left: ${result.rate.remaining ?? "?"} of ${result.rate.limit}${
                      result.rate.reset ? `, resets ${formatReset(result.rate.reset)}` : ""
                    }. `
                  : null}
                Exports follow the filter below. Lines starting with # are notes; every other line is a link.
              </p>

              {result.errors.length > 0 ? (
                <ul className="border border-primary bg-surface px-3 py-2 text-sm text-fg">
                  {result.errors.map((item) => (
                    <li key={item.id}>
                      {labelFor(item.id)}: {item.message}
                    </li>
                  ))}
                </ul>
              ) : null}

              {result.presetStats.length > 0 ? (
                <ul className="flex flex-col gap-1 text-sm text-muted">
                  {result.presetStats.map((stat) => (
                    <li key={stat.id}>
                      {labelFor(stat.id)}: {stat.indexed.toLocaleString()} indexed, {stat.taken} read
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex gap-2 overflow-x-auto pb-1">
                <FilterChip on={filter === "all"} onClick={() => setFilter("all")} label={`All leads ${listed.length}`} />
                {PRESETS.filter((preset) => result.presetStats.some((stat) => stat.id === preset.id)).map(
                  (preset) => (
                    <FilterChip
                      key={preset.id}
                      on={filter === preset.id}
                      onClick={() => setFilter(preset.id)}
                      label={preset.label}
                    />
                  ),
                )}
                {result.clusters.map((cluster) => (
                  <FilterChip
                    key={cluster.id}
                    on={filter === `cluster:${cluster.id}`}
                    onClick={() => setFilter(`cluster:${cluster.id}`)}
                    label={cluster.title}
                  />
                ))}
              </div>

              {shown.length === 0 ? (
                <p className="border border-border bg-surface px-4 py-6 text-sm text-muted">
                  Nothing cleared the cut
                  {result.discarded > 0 ? ` (${result.discarded} search hits had no lure phrase)` : ""}. Widen
                  the window or pick another batch. Held rows stay out of the text files.
                </p>
              ) : (
                <ul className="flex flex-col border border-border">
                  {shown.map((repo) => (
                    <li key={repo.fullName} className="border-b border-border bg-surface px-4 py-4 last:border-b-0">
                      <RepoRow repo={repo} />
                    </li>
                  ))}
                </ul>
              )}

              {held.length > 0 ? (
                <details className="border border-border bg-surface px-4 py-3">
                  <summary className="min-h-11 cursor-pointer text-sm text-fg">
                    Held back ({held.length}) — not in the exports
                  </summary>
                  <ul className="mt-3 flex flex-col gap-3">
                    {held.slice(0, 25).map((repo) => (
                      <li key={repo.fullName} className="text-sm">
                        <a
                          href={repo.url}
                          className="break-all text-fg underline decoration-border underline-offset-4"
                        >
                          {repo.fullName}
                        </a>
                        <p className="mt-1 text-muted">{repo.reasons.map((reason) => reason.label).join(" · ")}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function labelFor(id: PresetId): string {
  return PRESETS.find((preset) => preset.id === id)?.label ?? id;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border bg-surface px-3 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl tabular-nums text-fg">{value}</p>
    </div>
  );
}

function ExportButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center justify-center gap-2 border border-border bg-surface px-3 text-sm text-fg"
    >
      <Download className="size-4" aria-hidden />
      {label}
    </button>
  );
}

function FilterChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-11 shrink-0 border px-3 text-sm ${
        on ? "border-primary bg-primary text-bg" : "border-border bg-surface text-fg"
      }`}
    >
      {label}
    </button>
  );
}

function RepoRow({ repo }: { repo: ScoredRepo }) {
  const created = repo.createdAt ? repo.createdAt.slice(0, 10) : "unknown";
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <a
          href={repo.url}
          className="break-all font-medium text-fg underline decoration-border underline-offset-4"
        >
          {repo.fullName}
        </a>
        {repo.description ? <p className="mt-1 text-sm text-muted">{repo.description}</p> : null}
        <p className="mt-2 text-sm text-muted">
          {repo.reasons.map((reason) => reason.label).join(" · ")}
        </p>
        <p className="mt-1 text-sm text-muted">
          {repo.stars} stars · {repo.forks} forks · {created} · {repo.presetIds.map(labelFor).join(", ")}
        </p>
      </div>
      <p
        className={`w-fit shrink-0 px-2 py-1 text-sm tabular-nums ${
          repo.tier === "review" ? "bg-primary text-bg" : "border border-primary text-primary"
        }`}
      >
        {repo.tier === "review" ? "Review" : "Lead"} {repo.score}
      </p>
    </div>
  );
}
