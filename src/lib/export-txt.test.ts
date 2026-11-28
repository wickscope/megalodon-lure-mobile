import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leadsFile, reviewFile } from "./export-txt.ts";
import { scoreRepo, type RepoInput } from "./score.ts";

function repo(overrides: Partial<RepoInput>): RepoInput {
  return {
    fullName: "owner/demo",
    repoName: "demo",
    url: "https://github.com/owner/demo",
    description: "",
    stars: 0,
    forks: 0,
    issues: 0,
    createdAt: "2026-11-20T00:00:00Z",
    owner: "owner",
    presetIds: ["stealer"],
    ...overrides,
  };
}

describe("export txt", () => {
  it("writes one github link per line and leaves held repos out", () => {
    const lead = scoreRepo(
      repo({
        fullName: "openword10/discord_token_grabber",
        repoName: "discord_token_grabber",
        url: "https://github.com/openword10/discord_token_grabber",
        owner: "openword10",
      }),
    );
    const held = scoreRepo(
      repo({
        fullName: "student/RSA-Keygen",
        repoName: "RSA-Keygen",
        url: "https://github.com/student/RSA-Keygen",
        description: "RSA keys for a lecture",
        presetIds: ["keygen"],
      }),
    );
    const review = reviewFile([lead, held], "2026-11-27T00:00:00.000Z", 180);
    const leads = leadsFile([lead, held], "2026-11-27T00:00:00.000Z", 180);
    const reviewLinks = review.split("\n").filter((line) => line.startsWith("https://"));
    const leadLinks = leads.split("\n").filter((line) => line.startsWith("https://"));
    assert.deepEqual(reviewLinks, ["https://github.com/openword10/discord_token_grabber"]);
    assert.deepEqual(leadLinks, ["https://github.com/openword10/discord_token_grabber"]);
    assert.equal(review.includes("student/RSA-Keygen"), false);
  });
});
