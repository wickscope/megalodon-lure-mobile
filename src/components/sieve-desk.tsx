import { useMemo, useRef, useState } from "react";
import { Download, Radar } from "lucide-react";
import { linksTxt, loadLibrary, saveLibrary, type Library } from "@/lib/library";
import { exportLinksFile } from "@/lib/export-txt";
import { runScan, type Progress } from "@/lib/sweep.functions";

export function SieveDesk() {
  const [library, setLibrary] = useState<Library>(() => loadLibrary());
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);
  const libraryRef = useRef(library);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  libraryRef.current = library;

  const links = useMemo(
    () =>
      [...library.entries].sort(
        (a, b) => b.firstSeen.localeCompare(a.firstSeen) || b.score - a.score,
      ),
    [library],
  );

  function onExport() {
    if (copiedTimer.current) {
      clearTimeout(copiedTimer.current);
      copiedTimer.current = null;
    }
    setCopied(false);
    // Share must start in this turn — no await before exportLinksFile.
    const outcome = exportLinksFile(linksTxt(links));
    if (outcome.mode !== "clipboard" || !outcome.done) return;
    void outcome.done.then((ok) => {
      if (!ok) return;
      setCopied(true);
      copiedTimer.current = setTimeout(() => {
        setCopied(false);
        copiedTimer.current = null;
      }, 2000);
    });
  }

  async function onScan() {
    setRunning(true);
    setMessage(null);
    setProgress({ phase: "Starting", done: 0, total: 0 });
    try {
      const result = await runScan(libraryRef.current, { onProgress: setProgress });
      saveLibrary(result.library);
      setLibrary(result.library);
      setFresh(new Set(result.added.map((e) => e.id)));
      const base =
        result.added.length > 0
          ? `${result.added.length} new link${result.added.length === 1 ? "" : "s"}.`
          : "No new links this time.";
      setMessage(result.note ? `${base} ${result.note}` : base);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Scan failed. Try again.");
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-16 pt-10">
        <h1 className="font-display text-4xl leading-none tracking-tight text-primary sm:text-6xl">
          megLURE
        </h1>

        <button
          type="button"
          onClick={onScan}
          disabled={running}
          className="inline-flex min-h-16 w-full items-center justify-center gap-3 bg-primary px-6 font-display text-3xl tracking-wide text-bg disabled:opacity-60"
        >
          <Radar className={`size-7 ${running ? "animate-spin" : ""}`} aria-hidden />
          {running ? "Scanning…" : "Scan"}
        </button>

        <div className="min-h-6 text-sm text-muted" aria-live="polite">
          {running && progress
            ? `${progress.phase}${progress.total ? ` ${progress.done}/${progress.total}` : ""}${progress.note ? ` · ${progress.note}` : ""}`
            : message}
        </div>

        {links.length > 0 ? (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted">{links.length} links</p>
              <button
                type="button"
                onClick={onExport}
                className="inline-flex min-h-11 items-center gap-2 border border-border bg-surface px-3 text-sm text-fg"
              >
                <Download className="size-4" aria-hidden />
                {copied ? "Copied" : "Export TXT"}
              </button>
            </div>
            <ul className="flex flex-col border border-border bg-surface">
              {links.map((entry) => (
                <li key={entry.id} className="border-b border-border last:border-b-0">
                  <a
                    href={entry.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-12 items-center gap-2 break-all px-3 py-2 text-sm text-fg underline decoration-border underline-offset-4"
                  >
                    {fresh.has(entry.id) ? (
                      <span className="size-2 shrink-0 bg-primary" aria-label="new" />
                    ) : null}
                    {entry.url.replace("https://github.com/", "")}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
