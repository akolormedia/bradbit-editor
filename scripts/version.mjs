#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VERSIONS_FILE = "versions.json";
const PACKAGE_FILE = "package.json";
const CARGO_FILE = "src-tauri/Cargo.toml";
const CARGO_LOCK_FILE = "src-tauri/Cargo.lock";
const TAURI_FILE = "src-tauri/tauri.conf.json";
const BETA_TAURI_FILE = "src-tauri/tauri.beta.conf.json";
const SIDECAR_FILE = "bradbit-cli.json";
const KIT_NAMES = ["guionista-kit", "libro-kit", "campaign-kit"];
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function readText(root, relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

function writeText(root, relative, value) {
  writeFileSync(path.join(root, relative), value);
}

function readJson(root, relative) {
  return JSON.parse(readText(root, relative));
}

function normalizeVersion(value, label) {
  const version = String(value ?? "").trim().replace(/^v/, "");
  if (!SEMVER.test(version)) {
    throw new Error(`${label} must be a valid SemVer version (found ${value ?? "missing"})`);
  }
  return version;
}

function kitPath(name) {
  return `src-tauri/resources/templates/${name}/bradbit-kit.json`;
}

export function readVersions(root = process.cwd()) {
  const raw = readJson(root, VERSIONS_FILE);
  const editor = normalizeVersion(raw.editor, "versions.editor");
  const sidecar = normalizeVersion(raw.sidecar, "versions.sidecar");
  const rawKits = raw.kits && typeof raw.kits === "object" ? raw.kits : {};
  const kits = {};
  for (const name of KIT_NAMES) {
    kits[name] = normalizeVersion(rawKits[name], `versions.kits.${name}`);
  }
  return { editor, sidecar, kits };
}

function cargoPackageVersion(text) {
  return /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? null;
}

function cargoLockVersion(text) {
  return /\[\[package\]\]\s*\nname = "bradbit-editor"\s*\nversion = "([^"]+)"/.exec(
    text,
  )?.[1] ?? null;
}

/**
 * Verifies every release pin. Missing beta config is fine until T-3.21.4 adds
 * it; when present, its version must match the editor.
 */
export function checkVersions(root = process.cwd()) {
  let versions;
  try {
    versions = readVersions(root);
  } catch (error) {
    return {
      ok: false,
      issues: [error instanceof Error ? error.message : String(error)],
      versions: null,
    };
  }

  const issues = [];
  const expect = (label, actual, expected) => {
    if (actual !== expected) {
      issues.push(`${label}: expected ${expected}, found ${actual ?? "missing"}`);
    }
  };
  const read = (label, fn) => {
    try {
      return fn();
    } catch (error) {
      issues.push(`${label}: ${error instanceof Error ? error.message : error}`);
      return null;
    }
  };

  const pkg = read(PACKAGE_FILE, () => readJson(root, PACKAGE_FILE));
  if (pkg) expect("package.json version", pkg.version, versions.editor);

  const tauri = read("Tauri config", () => readJson(root, TAURI_FILE));
  if (tauri) expect("tauri.conf.json version", tauri.version, versions.editor);

  if (existsSync(path.join(root, BETA_TAURI_FILE))) {
    const beta = read("Tauri beta config", () => readJson(root, BETA_TAURI_FILE));
    if (beta) expect("tauri.beta.conf.json version", beta.version, versions.editor);
  }

  const cargo = read(CARGO_FILE, () => readText(root, CARGO_FILE));
  if (cargo) {
    expect("Cargo.toml package version", cargoPackageVersion(cargo), versions.editor);
  }

  const lock = read(CARGO_LOCK_FILE, () => readText(root, CARGO_LOCK_FILE));
  if (lock) {
    expect("Cargo.lock package version", cargoLockVersion(lock), versions.editor);
  }

  const sidecar = read(SIDECAR_FILE, () => readJson(root, SIDECAR_FILE));
  if (sidecar) {
    expect(
      "bradbit-cli.json version",
      String(sidecar.version ?? "").replace(/^v/, ""),
      versions.sidecar,
    );
  }

  for (const name of KIT_NAMES) {
    const kit = read(kitPath(name), () => readJson(root, kitPath(name)));
    if (kit) expect(`${name} version`, kit.version, versions.kits[name]);
  }

  return { ok: issues.length === 0, issues, versions };
}

function replaceJsonVersion(root, relative, version) {
  const text = readText(root, relative);
  const next = text.replace(
    /("version"\s*:\s*")[^"]+(")/,
    `$1${version}$2`,
  );
  if (next === text && !text.includes(`"version": "${version}"`)) {
    throw new Error(`Could not update the version in ${relative}`);
  }
  writeText(root, relative, next);
}

function replaceCargoVersion(root, version) {
  const text = readText(root, CARGO_FILE);
  const next = text.replace(
    /(^\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m,
    `$1${version}$2`,
  );
  if (next === text && cargoPackageVersion(text) !== version) {
    throw new Error("Could not update the [package] version in Cargo.toml");
  }
  writeText(root, CARGO_FILE, next);
}

function replaceCargoLockVersion(root, version) {
  const text = readText(root, CARGO_LOCK_FILE);
  const next = text.replace(
    /(\[\[package\]\]\s*\nname = "bradbit-editor"\s*\nversion = ")[^"]+(")/,
    `$1${version}$2`,
  );
  if (next === text && cargoLockVersion(text) !== version) {
    throw new Error("Could not update the bradbit-editor package in Cargo.lock");
  }
  writeText(root, CARGO_LOCK_FILE, next);
}

/** Writes every editor, sidecar and kit pin from versions.json. */
export function writeVersions(root = process.cwd()) {
  const versions = readVersions(root);
  replaceJsonVersion(root, PACKAGE_FILE, versions.editor);
  replaceJsonVersion(root, TAURI_FILE, versions.editor);
  if (existsSync(path.join(root, BETA_TAURI_FILE))) {
    replaceJsonVersion(root, BETA_TAURI_FILE, versions.editor);
  }
  replaceCargoVersion(root, versions.editor);
  replaceCargoLockVersion(root, versions.editor);
  replaceJsonVersion(root, SIDECAR_FILE, `v${versions.sidecar}`);
  for (const name of KIT_NAMES) {
    replaceJsonVersion(root, kitPath(name), versions.kits[name]);
  }
  return checkVersions(root);
}

/** Changes the editor version in versions.json, then syncs every file. */
export function setEditorVersion(root, version) {
  const normalized = normalizeVersion(version, "editor version");
  const file = path.join(root, VERSIONS_FILE);
  const raw = JSON.parse(readFileSync(file, "utf8"));
  raw.editor = normalized;
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
  return writeVersions(root);
}

function printResult(result) {
  if (result.ok) {
    const { versions } = result;
    if (versions) {
      console.log(
        `Versions OK: editor ${versions.editor}, sidecar ${versions.sidecar}, kits ${Object.values(
          versions.kits,
        ).join(", ")}`,
      );
    }
    return 0;
  }
  for (const issue of result.issues) console.error(`- ${issue}`);
  return 1;
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  if (argv.includes("--check")) {
    return printResult(checkVersions(root));
  }
  if (argv.includes("--write")) {
    return printResult(writeVersions(root));
  }
  const setIndex = argv.indexOf("--set");
  if (setIndex >= 0) {
    const version = argv[setIndex + 1];
    if (!version) {
      console.error("Usage: npm run version:set -- <version>");
      return 1;
    }
    return printResult(setEditorVersion(root, version));
  }
  console.log(`Usage:
  npm run version:check          Verify every pin against versions.json
  npm run version:write          Sync editor, sidecar and kit versions
  npm run version:set -- 0.1.0   Change the editor version and sync`);
  return argv.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
