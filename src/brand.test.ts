import { describe, expect, it } from "vitest";
import {
  activeBrand,
  appNameFor,
  brandData,
  bundleIdFor,
  dataDirFor,
  identityForBundleId,
  keychainFor,
  legacyBrand,
  targetBrand,
} from "./brand";

describe("brand source (T-3.22.2)", () => {
  it("keeps the legacy identity active until the cutover", () => {
    expect(brandData.active).toBe("legacy");
    expect(activeBrand).toEqual(legacyBrand);
    expect(activeBrand.product).toBe("Bradbit Editor");
    expect(activeBrand.bundleId).toBe("com.bradbit.editor");
  });

  it("defines the Lukuma target identity", () => {
    expect(targetBrand.product).toBe("Lukuma Text Editor");
    expect(targetBrand.betaProduct).toBe("Lukuma Text Editor Beta");
    expect(targetBrand.bundleId).toBe("io.lukuma.text");
    expect(targetBrand.betaBundleId).toBe("io.lukuma.text.beta");
    expect(targetBrand.dataDir).toBe("Lukuma Text Editor");
    expect(targetBrand.keychain).toBe("io.lukuma.text");
    expect(targetBrand.kitDir).toBe(".lukuma");
    expect(targetBrand.cli).toBe("lukuma");
  });

  it("resolves names by channel for either identity", () => {
    expect(appNameFor(legacyBrand, "beta")).toBe("Bradbit Editor Beta");
    expect(appNameFor(targetBrand, "beta")).toBe("Lukuma Text Editor Beta");
    expect(dataDirFor(targetBrand, "stable")).toBe("Lukuma Text Editor");
    expect(dataDirFor(targetBrand, "beta")).toBe("Lukuma Text Editor Beta");
    expect(keychainFor(targetBrand, "stable")).toBe("io.lukuma.text");
    expect(keychainFor(targetBrand, "beta")).toBe("io.lukuma.text.beta");
    expect(bundleIdFor(targetBrand, "beta")).toBe("io.lukuma.text.beta");
  });

  it("recognizes legacy and target bundle IDs", () => {
    expect(identityForBundleId("com.bradbit.editor")?.channel).toBe("stable");
    expect(identityForBundleId("com.bradbit.editor.beta")?.channel).toBe("beta");
    expect(identityForBundleId("io.lukuma.text")?.identity).toBe(targetBrand);
    expect(identityForBundleId("io.lukuma.text.beta")?.channel).toBe("beta");
    expect(identityForBundleId("com.example.other")).toBeNull();
  });
});
