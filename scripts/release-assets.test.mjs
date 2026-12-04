import { describe, expect, it } from "vitest";
import { releaseAssetName } from "./release-assets.mjs";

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
});
