import assert from "node:assert/strict";
import { it, describe } from "node:test";
import {
  downloadAnchorSupported,
  exportLinksFile,
  linksTxt,
} from "./export-txt.ts";
import {
  LIBRARY_KEY,
  OLD_LIBRARY_KEYS,
  loadLibrary,
  saveLibrary,
} from "./library.ts";

it("txt has only links, one per line, no header, no repeats", () => {
  const txt = linksTxt([
    { url: "https://github.com/a/b" },
    { url: "https://github.com/A/B" },
    { url: "https://github.com/c/d" },
  ]);
  assert.equal(txt, "https://github.com/a/b\nhttps://github.com/c/d\n");
});

describe("exportLinksFile", () => {
  it("uses Web Share with links.txt when canShare supports files, and does not call later paths", () => {
    const calls: string[] = [];
    const outcome = exportLinksFile("https://github.com/a/b\n", {
      canShare: () => {
        calls.push("canShare");
        return true;
      },
      share: (data) => {
        calls.push("share");
        assert.equal(data.files.length, 1);
        assert.equal(data.files[0].name, "links.txt");
        assert.equal(data.files[0].type, "text/plain");
      },
      download: () => {
        calls.push("download");
        return true;
      },
      openTab: () => {
        calls.push("openTab");
        return true;
      },
      copy: () => {
        calls.push("copy");
        return true;
      },
    });
    assert.equal(outcome.mode, "share");
    assert.deepEqual(calls, ["canShare", "share"]);
  });

  it("falls back to <a download> when share is unavailable", () => {
    const calls: string[] = [];
    const outcome = exportLinksFile("https://github.com/a/b\n", {
      canShare: () => false,
      share: () => {
        calls.push("share");
      },
      download: (filename, body) => {
        calls.push("download");
        assert.equal(filename, "links.txt");
        assert.equal(body, "https://github.com/a/b\n");
        return true;
      },
      openTab: () => {
        calls.push("openTab");
        return true;
      },
      copy: () => {
        calls.push("copy");
        return true;
      },
    });
    assert.equal(outcome.mode, "download");
    assert.deepEqual(calls, ["download"]);
  });

  it("opens a new tab when download is unavailable", () => {
    const calls: string[] = [];
    const outcome = exportLinksFile("https://github.com/a/b\n", {
      canShare: () => false,
      download: () => false,
      openTab: (body) => {
        calls.push("openTab");
        assert.equal(body, "https://github.com/a/b\n");
        return true;
      },
      copy: () => {
        calls.push("copy");
        return true;
      },
    });
    assert.equal(outcome.mode, "tab");
    assert.deepEqual(calls, ["openTab"]);
  });

  it("copies to the clipboard when share, download, and tab all fail", async () => {
    const outcome = exportLinksFile("https://github.com/a/b\n", {
      canShare: () => false,
      download: () => false,
      openTab: () => false,
      copy: (body) => {
        assert.equal(body, "https://github.com/a/b\n");
        return true;
      },
    });
    assert.equal(outcome.mode, "clipboard");
    assert.equal(await outcome.done, true);
  });
});

it("treats iOS and iPadOS as unable to use <a download>", () => {
  assert.equal(downloadAnchorSupported({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }), false);
  assert.equal(downloadAnchorSupported({ userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)" }), false);
  assert.equal(downloadAnchorSupported({ platform: "MacIntel", maxTouchPoints: 5, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }), false);
  assert.equal(downloadAnchorSupported({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0", platform: "Win32", maxTouchPoints: 0 }), true);
});

describe("library storage bump", () => {
  it("starts the v2 key empty and deletes old scan history keys", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    store.set(
      "megalodon-lure:library:v1",
      JSON.stringify({
        entries: [{ id: 1, url: "https://github.com/old/repo", score: 1, firstSeen: "x" }],
        hopped: { old: "x" },
      }),
    );
    const lib = loadLibrary(storage);
    assert.equal(lib.entries.length, 0);
    assert.deepEqual(Object.keys(lib.hopped), []);
    assert.equal(store.has("megalodon-lure:library:v1"), false);
    assert.equal(OLD_LIBRARY_KEYS.includes("megalodon-lure:library:v1"), true);
    saveLibrary(
      { entries: [{ id: 2, url: "https://github.com/n/e", score: 1, firstSeen: "y" }], hopped: {} },
      storage,
    );
    assert.equal(store.has(LIBRARY_KEY), true);
    assert.equal(LIBRARY_KEY, "megLURE:library:v2");
    assert.equal(store.has("megalodon-lure:library:v1"), false);
    const again = loadLibrary(storage);
    assert.equal(again.entries.length, 1);
    assert.equal(again.entries[0].id, 2);
  });
});
