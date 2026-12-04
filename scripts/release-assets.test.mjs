import { describe, expect, it } from "vitest";
import { releaseAssetName, updateArtifactName } from "./release-assets.mjs";

describe("release asset names (T-3.21.7)", () => {
  it("matches the dots GitHub uses for DMG assets", () => {
    expect(
      releaseAssetName(
        "/tmp/src-tauri/target/universal-apple-darwin/release/bundle/dmg/Bradbit Editor Beta_0.1.0-beta.1_universal.dmg",
      ),
    ).toBe("Bradbit.Editor.Beta_0.1.0-beta.1_universal.dmg");
    expect(
      releaseAssetName("Bradbit Editor_0.1.0_universal.dmg"),
    ).toBe("Bradbit.Editor_0.1.0_universal.dmg");
  });

  it("names updater archives consistently for every channel", () => {
    expect(
      updateArtifactName("Bradbit Editor Beta", "0.2.0-beta.1"),
    ).toBe("Bradbit.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz");
    expect(updateArtifactName("Bradbit Editor", "0.2.0")).toBe(
      "Bradbit.Editor_0.2.0_universal.app.tar.gz",
    );
  });
});
