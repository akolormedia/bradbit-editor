import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  channelFromBundleId,
  compareVersions,
  decideUpdate,
  endpointForChannel,
  isNewerVersion,
  parseSemVer,
  parseUpdateManifest,
  platformKeyForArch,
  UpdateManifest,
} from "./contract";

function manifest(
  overrides: Partial<UpdateManifest> = {},
): UpdateManifest {
  return {
    channel: "stable",
    version: "0.1.1",
    notes: "Fix",
    pubDate: "2026-12-04T00:00:00Z",
    platforms: {
      "darwin-aarch64": {
        signature: "signature-arm64",
        url: "https://updates.bradbit.io/stable/Bradbit-0.1.1-aarch64.app.tar.gz",
      },
      "darwin-x86_64": {
        signature: "signature-x64",
        url: "https://updates.bradbit.io/stable/Bradbit-0.1.1-x64.app.tar.gz",
      },
    },
    ...overrides,
  };
}

describe("updater contract (T-3.21.6)", () => {
  it("derives the channel from the bundle identifier", () => {
    expect(channelFromBundleId("com.bradbit.editor")).toBe("stable");
    expect(channelFromBundleId("com.bradbit.editor.beta")).toBe("beta");
    expect(channelFromBundleId("io.lukuma.text")).toBe("stable");
    expect(channelFromBundleId("io.lukuma.text.beta")).toBe("beta");
    expect(channelFromBundleId("com.example.other")).toBeNull();
  });

  it("matches the bundle identifiers in the Tauri configs", () => {
    const stable = JSON.parse(
      readFileSync("src-tauri/tauri.conf.json", "utf8"),
    );
    const beta = JSON.parse(
      readFileSync("src-tauri/tauri.beta.conf.json", "utf8"),
    );
    expect(channelFromBundleId(stable.identifier)).toBe("stable");
    expect(channelFromBundleId(beta.identifier)).toBe("beta");
  });

  it("keeps the published JSON Schema aligned with the parser", () => {
    const schema = JSON.parse(
      readFileSync("docs/updater-manifest.schema.json", "utf8"),
    );
    expect(schema.required).toEqual(["channel", "version", "platforms"]);
    expect(schema.properties.channel.enum).toEqual(["stable", "beta"]);
    expect(
      schema.properties.platforms.additionalProperties.required,
    ).toEqual(["signature", "url"]);
    const urlPattern =
      schema.properties.platforms.additionalProperties.properties.url.pattern;
    expect(urlPattern).toBe("^https://");
  });

  it("builds channel-specific HTTPS endpoints", () => {
    expect(endpointForChannel("https://updates.bradbit.io", "stable")).toBe(
      "https://updates.bradbit.io/stable/latest.json",
    );
    expect(endpointForChannel("https://updates.bradbit.io/updates/", "beta")).toBe(
      "https://updates.bradbit.io/updates/beta/latest.json",
    );
    expect(() => endpointForChannel("http://localhost:1420", "stable")).toThrow(
      /HTTPS/,
    );
  });

  it("orders SemVer prereleases, releases and build metadata", () => {
    expect(compareVersions("0.1.0-alpha.5", "0.1.0-beta.1")).toBeLessThan(0);
    expect(compareVersions("0.1.0-beta.1", "0.1.0")).toBeLessThan(0);
    expect(compareVersions("0.1.0", "0.1.1")).toBeLessThan(0);
    expect(compareVersions("0.1.0+build.9", "0.1.0")).toBe(0);
    expect(compareVersions("0.1.0-alpha.2", "0.1.0-alpha.10")).toBeLessThan(0);
    expect(compareVersions("0.1.0-alpha.B", "0.1.0-alpha.a")).toBeLessThan(0);
    expect(
      compareVersions(
        "0.1.0-alpha.9007199254740992",
        "0.1.0-alpha.9007199254740993",
      ),
    ).toBeLessThan(0);
    expect(isNewerVersion("0.1.0", "0.1.0-beta.1")).toBe(true);
    expect(parseSemVer("1.2.3-beta.4")).toMatchObject({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ["beta", "4"],
    });
    expect(() => parseSemVer("0.1")).toThrow(/Invalid SemVer/);
    expect(() => parseSemVer("0.1.0-alpha..1")).toThrow(/Invalid SemVer/);
    expect(() => parseSemVer("v0.1.0")).toThrow(/Invalid SemVer/);
  });

  it("parses a valid stable or beta manifest", () => {
    const stable = parseUpdateManifest({
      channel: "stable",
      version: "0.1.1",
      notes: "Fix",
      pub_date: "2026-12-04T00:00:00Z",
      platforms: {
        "darwin-aarch64": {
          signature: "signature",
          url: "https://updates.bradbit.io/stable/app.tar.gz",
        },
      },
    });
    expect(stable.channel).toBe("stable");
    expect(stable.pubDate).toBe("2026-12-04T00:00:00Z");

    const beta = parseUpdateManifest(
      manifest({
        channel: "beta",
        version: "0.1.1-beta.1",
        platforms: {
          "darwin-aarch64": {
            signature: "signature",
            url: "https://updates.bradbit.io/beta/app.tar.gz",
          },
        },
      }),
    );
    expect(beta.channel).toBe("beta");
  });

  it("rejects malformed manifests and insecure platform URLs", () => {
    expect(() => parseUpdateManifest(null)).toThrow(/object/);
    expect(() =>
      parseUpdateManifest({
        ...manifest(),
        channel: "nightly",
      }),
    ).toThrow(/stable or beta/);
    expect(() =>
      parseUpdateManifest({
        ...manifest(),
        version: "0.1",
      }),
    ).toThrow(/Invalid SemVer/);
    expect(() =>
      parseUpdateManifest({
        ...manifest(),
        platforms: {},
      }),
    ).toThrow(/at least one platform/);
    expect(() =>
      parseUpdateManifest({
        ...manifest(),
        platforms: {
          "darwin-aarch64": {
            signature: "",
            url: "https://updates.bradbit.io/app.tar.gz",
          },
        },
      }),
    ).toThrow(/signature/);
    expect(() =>
      parseUpdateManifest({
        ...manifest(),
        platforms: {
          "darwin-aarch64": {
            signature: "signature",
            url: "http://updates.bradbit.io/app.tar.gz",
          },
        },
      }),
    ).toThrow(/HTTPS/);
  });

  it("allows newer updates only from the matching channel", () => {
    const stable = decideUpdate({
      currentVersion: "0.1.0",
      currentChannel: "stable",
      endpointChannel: "stable",
      manifest: manifest(),
      platform: platformKeyForArch("arm64"),
    });
    expect(stable.allowed).toBe(true);
    expect(stable.platform).toBe("darwin-aarch64");

    const cross = decideUpdate({
      currentVersion: "0.1.0",
      currentChannel: "stable",
      manifest: manifest({ channel: "beta" }),
      platform: "darwin-aarch64",
    });
    expect(cross).toMatchObject({ allowed: false, reason: "channel-mismatch" });

    const endpoint = decideUpdate({
      currentVersion: "0.1.0",
      currentChannel: "stable",
      endpointChannel: "beta",
      manifest: manifest(),
      platform: "darwin-aarch64",
    });
    expect(endpoint).toMatchObject({
      allowed: false,
      reason: "endpoint-mismatch",
    });
  });

  it("rejects same, older and missing-platform updates", () => {
    const same = decideUpdate({
      currentVersion: "0.1.1",
      currentChannel: "stable",
      manifest: manifest(),
      platform: "darwin-aarch64",
    });
    expect(same).toMatchObject({ allowed: false, reason: "not-newer" });

    const missing = decideUpdate({
      currentVersion: "0.1.0",
      currentChannel: "stable",
      manifest: manifest(),
      platform: "darwin-universal",
    });
    expect(missing).toMatchObject({ allowed: false, reason: "platform-missing" });

    const beta = decideUpdate({
      currentVersion: "0.1.1-beta.1",
      currentChannel: "beta",
      endpointChannel: "beta",
      manifest: manifest({ channel: "beta", version: "0.1.1-beta.2" }),
      platform: "darwin-aarch64",
    });
    expect(beta.allowed).toBe(true);
  });
});
