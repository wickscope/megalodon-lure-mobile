import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildClusters, scoreRepo, type RepoInput } from "./score.ts";

const NOW = Date.parse("2026-11-27T12:00:00Z");

function repo(overrides: Partial<RepoInput> = {}): RepoInput {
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
    presetIds: ["nitro"],
    ...overrides,
  };
}

describe("scoreRepo", () => {
  it("flags a nitro desktop bundle from a throwaway owner", () => {
    const scored = scoreRepo(
      repo({
        fullName: "carlos-lane-09/discord-nitro-premium-desktop",
        repoName: "discord-nitro-premium-desktop",
        owner: "carlos-lane-09",
        description: "Discord Nitro Premium desktop setup with a standalone offline bundle and portable mode.",
        stars: 209,
        presetIds: ["nitro"],
      }),
      NOW,
    );
    assert.equal(scored.tier, "review");
    assert.ok(scored.score >= 65);
  });

  it("does not export a nitro tracker bot", () => {
    const scored = scoreRepo(
      repo({
        repoName: "discord-nitro-tracker",
        fullName: "someone/discord-nitro-tracker",
        description: "Discord Nitro gift tracker and monitor bot",
        stars: 1,
      }),
      NOW,
    );
    assert.equal(scored.tier, "held");
    assert.ok(scored.score < 45);
  });

  it("holds a defensive blocklist that only mentions drainers", () => {
    const scored = scoreRepo(
      repo({
        repoName: "fisphish",
        description: "Threat intelligence blocklist for Discord scams and crypto drainers",
        presetIds: ["stealer"],
      }),
      NOW,
    );
    assert.equal(scored.tier, "held");
    assert.equal(scored.score, 0);
  });

  it("discards token grabbing that is not a grabber", () => {
    const scored = scoreRepo(
      repo({
        repoName: "tmux-uzi",
        description: "Fast, fuzzy token grabbing for tmux.",
        presetIds: ["stealer"],
      }),
      NOW,
    );
    assert.equal(scored.tier, "discard");
  });

  it("reviews a token grabber named as such", () => {
    const scored = scoreRepo(
      repo({
        repoName: "discord_token_grabber",
        fullName: "openword10/discord_token_grabber",
        owner: "openword10",
        description: "",
        presetIds: ["stealer"],
      }),
      NOW,
    );
    assert.equal(scored.tier, "review");
  });

  it("holds a coursework keygen and reviews a product keygen", () => {
    const course = scoreRepo(
      repo({
        repoName: "RSA-Keygen",
        description: "Interactive program for 2048 bit RSA keys, for a lecture.",
        presetIds: ["keygen"],
      }),
      NOW,
    );
    assert.equal(course.tier, "held");

    const product = scoreRepo(
      repo({
        repoName: "Camtasia-Keygen-Latest-Version",
        description: "Camtasia keygen and license key. Pre-activated full version setup.",
        stars: 0,
        presetIds: ["keygen"],
      }),
      NOW,
    );
    assert.equal(product.tier, "review");
  });

  it("holds an executor guide and lists a named executor drop", () => {
    const guide = scoreRepo(
      repo({
        repoName: "roblox-executor-guide",
        description: "A community guide to Roblox scripting tools and online safety.",
        presetIds: ["executor"],
      }),
      NOW,
    );
    assert.equal(guide.tier, "held");

    const drop = scoreRepo(
      repo({
        repoName: "solara-roblox-executor-2026",
        description: "Free external Roblox executor. No key, ready in a minute.",
        stars: 153,
        forks: 0,
        issues: 0,
        createdAt: "2026-11-27T00:00:00Z",
        presetIds: ["executor"],
      }),
      NOW,
    );
    assert.ok(drop.tier === "review" || drop.tier === "lead");
    assert.ok(drop.score >= 45);
  });

  it("lists an exact typosquat and ignores a longer project name", () => {
    const exact = scoreRepo(
      repo({ repoName: "colourama", description: "", presetIds: ["typo"] }),
      NOW,
    );
    assert.equal(exact.tier, "lead");

    const longer = scoreRepo(
      repo({
        repoName: "axois_website",
        description: "class project",
        presetIds: ["typo"],
      }),
      NOW,
    );
    assert.equal(longer.tier, "discard");
  });

  it("does not treat crack inspection research as a lead", () => {
    const scored = scoreRepo(
      repo({
        repoName: "concrete-crack-segmentation",
        description: "Classical crack segmentation and measurement coursework.",
        presetIds: ["keygen"],
      }),
      NOW,
    );
    assert.notEqual(scored.tier, "review");
    assert.notEqual(scored.tier, "lead");
  });
});

describe("buildClusters", () => {
  it("groups three leads that share a star count", () => {
    const repos = [1, 2, 3].map((index) =>
      scoreRepo(
        repo({
          fullName: `owner${index}/discord-nitro-premium-${index}`,
          repoName: `discord-nitro-premium-${index}`,
          owner: `owner${index}`,
          description: `Unique blurb number ${index} for a portable premium bundle.`,
          stars: 209,
          createdAt: "2026-11-20T00:00:00Z",
        }),
        NOW,
      ),
    );
    assert.ok(repos.every((item) => item.tier === "review" || item.tier === "lead"));
    const clusters = buildClusters(repos);
    assert.ok(clusters.some((cluster) => cluster.id === "stars-209"));
  });
});
