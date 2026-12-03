import { afterEach, describe, expect, it } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkVersions,
  readVersions,
  setEditorVersion,
  writeVersions,
} from "./version.mjs";

const roots = [];

function write(root, relative, content) {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function read(root, relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

function fixture(overrides = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "bradbit-version-"));
  roots.push(root);
  const versions = {
    editor: "0.1.0-alpha.5",
    sidecar: "0.1.0-alpha.3",
    kits: {
      "guionista-kit": "1.0.0",
      "libro-kit": "1.0.0",
      "campaign-kit": "1.0.0",
    },
    ...overrides,
  };
  if (overrides.kits) {
    versions.kits = {
      "guionista-kit": "1.0.0",
      "libro-kit": "1.0.0",
      "campaign-kit": "1.0.0",
      ...overrides.kits,
    };
  }
  write(root, "versions.json", `${JSON.stringify(versions, null, 2)}\n`);
  write(
    root,
    "package.json",
    `${JSON.stringify(
      { name: "bradbit-editor", version: versions.editor },
      null,
      2,
    )}\n`,
  );
  write(
    root,
    "src-tauri/Cargo.toml",
    `[package]\nname = "bradbit-editor"\nversion = "${versions.editor}"\n\n[dependencies]\n`,
  );
  write(
    root,
    "src-tauri/Cargo.lock",
    `version = 4\n\n[[package]]\nname = "bradbit-editor"\nversion = "${versions.editor}"\ndependencies = []\n`,
  );
  write(
    root,
    "src-tauri/tauri.conf.json",
    `${JSON.stringify(
      { productName: "Bradbit Editor", version: versions.editor },
      null,
      2,
    )}\n`,
  );
  write(
    root,
    "bradbit-cli.json",
    `${JSON.stringify(
      { repository: "akolormedia/bradbit-cli", version: `v${versions.sidecar}` },
      null,
      2,
    )}\n`,
  );
  for (const [name, version] of Object.entries(versions.kits)) {
    write(
      root,
      `src-tauri/resources/templates/${name}/bradbit-kit.json`,
      `${JSON.stringify({ id: name, version }, null, 2)}\n`,
    );
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("release version sync (T-3.21.3)", () => {
  it("accepts a fully synchronized fixture", () => {
    const root = fixture();
    const result = checkVersions(root);
    expect(result.ok).toBe(true);
    expect(result.versions).toMatchObject({
      editor: "0.1.0-alpha.5",
      sidecar: "0.1.0-alpha.3",
    });
    expect(readVersions(root).kits["guionista-kit"]).toBe("1.0.0");
  });

  it("reports mismatched editor files", () => {
    const root = fixture();
    write(
      root,
      "package.json",
      `${JSON.stringify({ name: "bradbit-editor", version: "0.1.0-alpha.4" })}\n`,
    );
    write(
      root,
      "src-tauri/Cargo.lock",
      `version = 4\n\n[[package]]\nname = "bradbit-editor"\nversion = "0.1.0-alpha.3"\n`,
    );
    const result = checkVersions(root);
    expect(result.ok).toBe(false);
    expect(result.issues.join("\n")).toContain("package.json version");
    expect(result.issues.join("\n")).toContain("Cargo.lock package version");
  });

  it("reports sidecar and kit pin mismatches", () => {
    const root = fixture();
    write(
      root,
      "bradbit-cli.json",
      `${JSON.stringify({
        repository: "akolormedia/bradbit-cli",
        version: "v0.1.0-alpha.2",
      })}\n`,
    );
    write(
      root,
      "src-tauri/resources/templates/libro-kit/bradbit-kit.json",
      `${JSON.stringify({ id: "libro-kit", version: "0.9.0" })}\n`,
    );
    const result = checkVersions(root);
    expect(result.ok).toBe(false);
    expect(result.issues.join("\n")).toContain("bradbit-cli.json version");
    expect(result.issues.join("\n")).toContain("libro-kit version");
  });

  it("writes every pin, including the optional beta config", () => {
    const root = fixture();
    write(
      root,
      "src-tauri/tauri.beta.conf.json",
      `${JSON.stringify({ productName: "Bradbit Editor Beta", version: "0.0.1" })}\n`,
    );
    write(
      root,
      "versions.json",
      `${JSON.stringify(
        {
          editor: "0.2.0",
          sidecar: "0.2.0-beta.1",
          kits: {
            "guionista-kit": "1.1.0",
            "libro-kit": "1.0.2",
            "campaign-kit": "1.0.2",
          },
        },
        null,
        2,
      )}\n`,
    );
    const result = writeVersions(root);
    expect(result.ok).toBe(true);
    expect(read(root, "package.json")).toContain('"version": "0.2.0"');
    expect(read(root, "src-tauri/Cargo.toml")).toContain('version = "0.2.0"');
    expect(read(root, "src-tauri/Cargo.lock")).toContain('version = "0.2.0"');
    expect(read(root, "src-tauri/tauri.conf.json")).toContain(
      '"version": "0.2.0"',
    );
    expect(
      JSON.parse(read(root, "src-tauri/tauri.beta.conf.json")).version,
    ).toBe("0.2.0");
    expect(read(root, "bradbit-cli.json")).toContain('"version": "v0.2.0-beta.1"');
    expect(
      read(
        root,
        "src-tauri/resources/templates/guionista-kit/bradbit-kit.json",
      ),
    ).toContain('"version": "1.1.0"');
  });

  it("changes the editor version without touching the other pins", () => {
    const root = fixture();
    const result = setEditorVersion(root, "0.1.0");
    expect(result.ok).toBe(true);
    expect(read(root, "versions.json")).toContain('"editor": "0.1.0"');
    expect(read(root, "package.json")).toContain('"version": "0.1.0"');
    expect(read(root, "bradbit-cli.json")).toContain(
      '"version": "v0.1.0-alpha.3"',
    );
  });

  it("rejects invalid SemVer values", () => {
    const root = fixture({ editor: "0.1" });
    const result = checkVersions(root);
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toContain("versions.editor");
  });
});
