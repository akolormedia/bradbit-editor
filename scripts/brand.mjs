#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const BRAND_FILE = "brand.json";
export const REQUIRED_FIELDS = [
  "brand",
  "product",
  "betaProduct",
  "bundleId",
  "betaBundleId",
  "dataDir",
  "betaDataDir",
  "keychain",
  "betaKeychain",
  "updaterKeychain",
  "channelEnv",
  "updaterBaseEnv",
  "cli",
  "sidecar",
  "kitManifest",
  "kitDir",
  "packageName",
  "cargoPackage",
  "cargoLib",
  "binary",
  "repository",
  "cliRepository",
  "updaterBaseUrl",
  "authorFallback",
  "docsRepository",
];

function readJson(root, relative) {
  return JSON.parse(readFileSync(path.join(root, relative), "utf8"));
}

function readText(root, relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

export function validateIdentity(identity, label) {
  const issues = [];
  if (!identity || typeof identity !== "object") {
    return [`${label} identity is missing`];
  }
  for (const field of REQUIRED_FIELDS) {
    if (typeof identity[field] !== "string" || identity[field].trim() === "") {
      issues.push(`${label}.${field} must be a non-empty string`);
    }
  }
  if (!/^(io\.lukuma\.text|com\.bradbit\.editor)(\.beta)?$/.test(identity.bundleId ?? "")) {
    issues.push(`${label}.bundleId is not a Bradbit/Lukuma identifier`);
  }
  if (identity.bundleId && identity.betaBundleId !== `${identity.bundleId}.beta`) {
    issues.push(`${label}.betaBundleId must be ${identity.bundleId}.beta`);
  }
  return issues;
}

export function validateBrand(brand) {
  const issues = [];
  if (!brand || typeof brand !== "object") {
    return ["brand.json must contain an object"];
  }
  if (brand.active !== "legacy" && brand.active !== "target") {
    issues.push('active must be "legacy" or "target"');
  }
  issues.push(...validateIdentity(brand.legacy, "legacy"));
  issues.push(...validateIdentity(brand.target, "target"));
  if (brand.legacy && brand.target) {
    if (brand.legacy.bundleId === brand.target.bundleId) {
      issues.push("legacy and target bundle IDs must differ");
    }
    if (brand.legacy.betaBundleId === brand.target.betaBundleId) {
      issues.push("legacy and target beta bundle IDs must differ");
    }
    if (brand.target.brand !== "Lukuma") {
      issues.push('target.brand must be "Lukuma"');
    }
    if (brand.target.product !== "Lukuma Text Editor") {
      issues.push('target.product must be "Lukuma Text Editor"');
    }
    if (brand.target.bundleId !== "io.lukuma.text") {
      issues.push('target.bundleId must be "io.lukuma.text"');
    }
    if (brand.target.betaBundleId !== "io.lukuma.text.beta") {
      issues.push('target.betaBundleId must be "io.lukuma.text.beta"');
    }
  }
  return issues;
}

export function readBrand(root = process.cwd()) {
  return readJson(root, BRAND_FILE);
}

export function activeIdentity(brand) {
  return brand[brand.active];
}

export function appNameFor(identity, channel) {
  return channel === "beta" ? identity.betaProduct : identity.product;
}

export function dataDirFor(identity, channel) {
  return channel === "beta" ? identity.betaDataDir : identity.dataDir;
}

export function keychainFor(identity, channel) {
  return channel === "beta" ? identity.betaKeychain : identity.keychain;
}

export function bundleIdFor(identity, channel) {
  return channel === "beta" ? identity.betaBundleId : identity.bundleId;
}

export function cargoPackageName(text) {
  return /\[package\][\s\S]*?^name\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? null;
}

export function cargoLibName(text) {
  return /\[lib\][\s\S]*?^name\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? null;
}

export function checkProject(root = process.cwd()) {
  const issues = [];
  let brand;
  try {
    brand = readBrand(root);
  } catch (error) {
    return {
      ok: false,
      issues: [`brand.json: ${error instanceof Error ? error.message : error}`],
      brand: null,
      identity: null,
    };
  }
  issues.push(...validateBrand(brand));
  const identity = activeIdentity(brand);

  const pkg = readJson(root, "package.json");
  if (pkg.name !== identity.packageName) {
    issues.push(`package.json name: expected ${identity.packageName}, found ${pkg.name}`);
  }

  const cargo = readText(root, "src-tauri/Cargo.toml");
  const cargoPackage = cargoPackageName(cargo);
  if (cargoPackage !== identity.cargoPackage) {
    issues.push(
      `Cargo.toml package: expected ${identity.cargoPackage}, found ${cargoPackage}`,
    );
  }
  const cargoLib = cargoLibName(cargo);
  if (cargoLib !== identity.cargoLib) {
    issues.push(`Cargo.toml lib: expected ${identity.cargoLib}, found ${cargoLib}`);
  }

  const tauri = readJson(root, "src-tauri/tauri.conf.json");
  if (tauri.productName !== identity.product) {
    issues.push(
      `tauri.conf.json productName: expected ${identity.product}, found ${tauri.productName}`,
    );
  }
  if (tauri.identifier !== identity.bundleId) {
    issues.push(
      `tauri.conf.json identifier: expected ${identity.bundleId}, found ${tauri.identifier}`,
    );
  }

  const beta = readJson(root, "src-tauri/tauri.beta.conf.json");
  if (beta.productName !== identity.betaProduct) {
    issues.push(
      `tauri.beta.conf.json productName: expected ${identity.betaProduct}, found ${beta.productName}`,
    );
  }
  if (beta.identifier !== identity.betaBundleId) {
    issues.push(
      `tauri.beta.conf.json identifier: expected ${identity.betaBundleId}, found ${beta.identifier}`,
    );
  }

  for (const [label, config] of [
    ["tauri.sidecar.conf.json", readJson(root, "src-tauri/tauri.sidecar.conf.json")],
    ["tauri.beta.conf.json", beta],
  ]) {
    const bins = config.bundle?.externalBin ?? [];
    const expected = `binaries/${identity.sidecar}`;
    if (!bins.includes(expected)) {
      issues.push(`${label} externalBin: expected ${expected}`);
    }
  }

  const cliFile = identity.cli === "bradbit" ? "bradbit-cli.json" : "lukuma-cli.json";
  try {
    const cli = readJson(root, cliFile);
    if (cli.repository !== identity.cliRepository) {
      issues.push(
        `${cliFile} repository: expected ${identity.cliRepository}, found ${cli.repository}`,
      );
    }
  } catch {
    // The CLI pin is renamed later in T-3.22.6; absence is allowed until then.
  }

  return {
    ok: issues.length === 0,
    issues,
    brand,
    identity,
  };
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  if (!argv.includes("--check")) {
    console.error("Usage: node scripts/brand.mjs --check");
    return 1;
  }
  const result = checkProject(root);
  if (!result.ok) {
    for (const issue of result.issues) console.error(`- ${issue}`);
    return 1;
  }
  const { brand, identity } = result;
  console.log(
    `Brand OK: active ${brand.active} (${identity.product}, ${identity.bundleId}) / target ${brand.target.product} (${brand.target.bundleId})`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
