import { describe, expect, it } from "vitest";
import {
  channelFor,
  readFileVersion,
  resolveReleaseMeta,
} from "./release-meta.mjs";

describe("release channel metadata (T-3.21.5)", () => {
  it("classifies stable, alpha, beta and unknown prereleases", () => {
    expect(channelFor("0.1.0")).toBe("stable");
    expect(channelFor("0.1.0-alpha.6")).toBe("alpha");
    expect(channelFor("0.1.0-beta.1")).toBe("beta");
    expect(channelFor("0.1.0-rc.1")).toBe("beta");
  });

  it("publishes a stable tag as latest and a beta tag as pre-release", () => {
    const stable = resolveReleaseMeta({
      refType: "tag",
      refName: "lukuma-v0.1.0",
      eventName: "push",
      fileVersion: "0.1.0",
    });
    expect(stable).toEqual({
      tag: "lukuma-v0.1.0",
      version: "0.1.0",
      channel: "stable",
      publish: true,
    });

    const beta = resolveReleaseMeta({
      refType: "tag",
      refName: "lukuma-v0.1.0-beta.1",
      eventName: "push",
      fileVersion: "0.1.0-beta.1",
    });
    expect(beta.tag).toBe("lukuma-v0.1.0-beta.1");
    expect(beta.channel).toBe("beta");
    expect(beta.publish).toBe(true);
  });

  it("supports a channel override for dry runs and manual builds", () => {
    const meta = resolveReleaseMeta({
      refType: "branch",
      refName: "main",
      channel: "beta",
      eventName: "workflow_dispatch",
      dryRun: true,
      fileVersion: "0.1.0-alpha.5",
    });
    expect(meta).toEqual({
      tag: "lukuma-v0.1.0-alpha.5",
      version: "0.1.0-alpha.5",
      channel: "beta",
      publish: false,
    });
  });

  it("never publishes from workflow_dispatch", () => {
    const meta = resolveReleaseMeta({
      tag: "lukuma-v0.1.0-beta.1",
      channel: "beta",
      eventName: "workflow_dispatch",
      dryRun: false,
      fileVersion: "0.1.0-beta.1",
    });
    expect(meta.publish).toBe(false);
  });

  it("accepts legacy v tags for rebuilding Bradbit releases", () => {
    const meta = resolveReleaseMeta({
      refType: "tag",
      refName: "v0.1.0-beta.1",
      eventName: "push",
      fileVersion: "0.1.0-beta.1",
    });
    expect(meta.tag).toBe("v0.1.0-beta.1");
    expect(meta.publish).toBe(true);
  });

  it("rejects a tag that does not match versions.json", () => {
    expect(() =>
      resolveReleaseMeta({
        refType: "tag",
        refName: "lukuma-v0.1.0-beta.2",
        eventName: "push",
        fileVersion: "0.1.0-beta.1",
      }),
    ).toThrow(/does not match/);
  });

  it("reads the current editor version", () => {
    expect(readFileVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
