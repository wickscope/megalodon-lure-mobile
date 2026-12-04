import assert from "node:assert/strict";
import { it } from "node:test";
import { linksCsv } from "./export-txt.ts";

it("csv has only links, one per row, no header, no repeats", () => {
  const csv = linksCsv([{ url: "https://github.com/a/b" }, { url: "https://github.com/A/B" }, { url: "https://github.com/c/d" }]);
  assert.equal(csv, "https://github.com/a/b\nhttps://github.com/c/d\n");
});
