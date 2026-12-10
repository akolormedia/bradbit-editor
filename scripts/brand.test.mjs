import { describe, expect, it } from "vitest";
import {
  activeIdentity,
  appNameFor,
  bundleIdFor,
  cargoLibName,
  cargoPackageName,
  checkProject,
  dataDirFor,
  keychainFor,
  readBrand,
  validateBrand,
} from "./brand.mjs";

describe("Lukuma brand source (T-3.22.2)", () => {
  it("activates the Lukuma identity", () => {
    const brand = readBrand();
    const active = activeIdentity(brand);
    expect(brand.active).toBe("target");
    expect(active.product).toBe("Lukuma Text Editor");
    expect(active.bundleId).toBe("io.lukuma.text");
    expect(appNameFor(active, "beta")).toBe("Lukuma Text Editor Beta");
    expect(dataDirFor(active, "stable")).toBe("Lukuma Text Editor");
    expect(dataDirFor(active, "beta")).toBe("Lukuma Text Editor Beta");
    expect(keychainFor(active, "stable")).toBe("io.lukuma.text");
    expect(keychainFor(active, "beta")).toBe("io.lukuma.text.beta");
    expect(bundleIdFor(active, "beta")).toBe("io.lukuma.text.beta");
  });

  it("defines the approved Lukuma target values", () => {
    const brand = readBrand();
    expect(brand.target.product).toBe("Lukuma Text Editor");
    expect(brand.target.betaProduct).toBe("Lukuma Text Editor Beta");
    expect(brand.target.bundleId).toBe("io.lukuma.text");
    expect(brand.target.betaBundleId).toBe("io.lukuma.text.beta");
    expect(brand.target.dataDir).toBe("Lukuma Text Editor");
    expect(brand.target.keychain).toBe("io.lukuma.text");
    expect(brand.target.updaterKeychain).toBe("lukuma.updater");
    expect(brand.target.cli).toBe("bradbit");
    expect(brand.target.kitManifest).toBe("lukuma-kit.json");
  });

  it("validates both identities and rejects drift", () => {
    const brand = readBrand();
    expect(validateBrand(brand)).toEqual([]);

    const missing = structuredClone(brand);
    delete missing.target.product;
    expect(validateBrand(missing).join("\n")).toContain("target.product");

    const duplicate = structuredClone(brand);
    duplicate.target.bundleId = duplicate.legacy.bundleId;
    expect(validateBrand(duplicate).join("\n")).toContain("must differ");

    const wrongBeta = structuredClone(brand);
    wrongBeta.target.betaBundleId = "io.lukuma.text-beta";
    expect(validateBrand(wrongBeta).join("\n")).toContain(
      "betaBundleId must be io.lukuma.text.beta",
    );
  });

  it("checks the repository config against the active identity", () => {
    const result = checkProject();
    expect(result.ok, result.issues.join("\n")).toBe(true);
    expect(result.identity?.product).toBe("Lukuma Text Editor");
  });

  it("parses the Cargo package and library names", () => {
    const cargo = `[package]\nname = "lukuma-editor"\nversion = "0.1.0"\n\n[lib]\nname = "lukuma_editor_lib"\n`;
    expect(cargoPackageName(cargo)).toBe("lukuma-editor");
    expect(cargoLibName(cargo)).toBe("lukuma_editor_lib");
    expect(cargoPackageName("[dependencies]\n")).toBeNull();
  });
});
