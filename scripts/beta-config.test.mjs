import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

describe("beta app config (T-3.21.4)", () => {
  it("uses a separate identity, icon and sidecar", () => {
    const config = JSON.parse(
      readFileSync("src-tauri/tauri.beta.conf.json", "utf8"),
    );
    expect(config.productName).toBe("Lukuma Text Editor Beta");
    expect(config.identifier).toBe("io.lukuma.text.beta");
    expect(config.bundle.icon).toContain("icons/beta-icon.png");
    expect(config.bundle.externalBin).toContain("binaries/bradbit");
    expect(existsSync("src-tauri/icons/beta-icon.png")).toBe(true);
  });
});
