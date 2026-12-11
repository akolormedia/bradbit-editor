import { describe, expect, it } from "vitest";
import { buildUpdateManifest } from "./update-manifest.mjs";

const base = {
  channel: "beta",
  version: "0.2.0-beta.1",
  notes: "Fixes and polish.",
  publishedAt: "2026-12-05T12:00:00Z",
  artifactName: "Lukuma.Text.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz",
  signature: "trusted-comment\nsignature-base64\n",
};

describe("updater manifest (T-3.5.8)", () => {
  it("builds a channel-scoped manifest with both macOS slices", () => {
    const manifest = buildUpdateManifest(base);
    expect(manifest.channel).toBe("beta");
    expect(manifest.version).toBe("0.2.0-beta.1");
    expect(manifest.notes).toBe("Fixes and polish.");
    expect(manifest.pub_date).toBe("2026-12-05T12:00:00.000Z");
    expect(Object.keys(manifest.platforms)).toEqual([
      "darwin-aarch64",
      "darwin-x86_64",
    ]);
    expect(manifest.platforms["darwin-aarch64"]).toEqual({
      signature: "trusted-comment\nsignature-base64",
      url: "https://github.com/akolormedia/lukuma-editor/releases/download/lukuma-v0.2.0-beta.1/Lukuma.Text.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz",
    });
    expect(manifest.platforms["darwin-x86_64"]).toEqual(
      manifest.platforms["darwin-aarch64"],
    );
  });

  it("builds stable manifests", () => {
    const manifest = buildUpdateManifest({
      ...base,
      channel: "stable",
      version: "0.2.0",
      artifactName: "Lukuma.Text.Editor_0.2.0_universal.app.tar.gz",
    });
    expect(manifest.channel).toBe("stable");
    expect(manifest.platforms["darwin-aarch64"].url).toContain(
      "/download/lukuma-v0.2.0/",
    );
  });

  it("allows an explicit legacy tag", () => {
    const manifest = buildUpdateManifest({ ...base, tag: "v0.2.0-beta.1" });
    expect(manifest.platforms["darwin-aarch64"].url).toContain(
      "/download/v0.2.0-beta.1/",
    );
  });

  it("rejects cross-channel versions, spaces and empty signatures", () => {
    expect(() =>
      buildUpdateManifest({ ...base, channel: "stable" }),
    ).toThrow(/does not belong/);
    expect(() =>
      buildUpdateManifest({ ...base, artifactName: "Lukuma Text Editor.app.tar.gz" }),
    ).toThrow(/spaces/);
    expect(() => buildUpdateManifest({ ...base, signature: " " })).toThrow(
      /signature/,
    );
    expect(() => buildUpdateManifest({ ...base, channel: "alpha" })).toThrow(
      /Unsupported/,
    );
    expect(() => buildUpdateManifest({ ...base, version: "v0.2.0-beta.1" })).toThrow(
      /leading v/,
    );
  });
});
