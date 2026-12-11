import { describe, expect, it } from "vitest";
import { releaseAssetName, updateArtifactName } from "./release-assets.mjs";

describe("release asset names (T-3.21.7)", () => {
  it("matches the dots GitHub uses for DMG assets", () => {
    expect(
      releaseAssetName(
        "/tmp/src-tauri/target/universal-apple-darwin/release/bundle/dmg/Lukuma Text Editor Beta_0.1.0-beta.1_universal.dmg",
      ),
    ).toBe("Lukuma.Text.Editor.Beta_0.1.0-beta.1_universal.dmg");
    expect(
      releaseAssetName("Lukuma Text Editor_0.1.0_universal.dmg"),
    ).toBe("Lukuma.Text.Editor_0.1.0_universal.dmg");
  });

  it("names updater archives consistently for every channel", () => {
    expect(
      updateArtifactName("Lukuma Text Editor Beta", "0.2.0-beta.1"),
    ).toBe("Lukuma.Text.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz");
    expect(updateArtifactName("Lukuma Text Editor", "0.2.0")).toBe(
      "Lukuma.Text.Editor_0.2.0_universal.app.tar.gz",
    );
  });
});
