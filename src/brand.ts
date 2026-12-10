import data from "../brand.json";

export type BrandChannel = "stable" | "beta";
export type BrandMode = "legacy" | "target";

export interface BrandIdentity {
  brand: string;
  product: string;
  betaProduct: string;
  bundleId: string;
  betaBundleId: string;
  dataDir: string;
  betaDataDir: string;
  keychain: string;
  betaKeychain: string;
  updaterKeychain: string;
  channelEnv: string;
  updaterBaseEnv: string;
  cli: string;
  sidecar: string;
  kitManifest: string;
  kitDir: string;
  packageName: string;
  cargoPackage: string;
  cargoLib: string;
  binary: string;
  repository: string;
  cliRepository: string;
  updaterBaseUrl: string;
  authorFallback: string;
  docsRepository: string;
}

export interface BrandData {
  schemaVersion: number;
  active: BrandMode;
  target: BrandIdentity;
  legacy: BrandIdentity;
}

export const brandData = data as BrandData;
export const targetBrand = brandData.target;
export const legacyBrand = brandData.legacy;
export const activeBrand = brandData[brandData.active];

export function appNameFor(
  identity: BrandIdentity,
  channel: BrandChannel,
): string {
  return channel === "beta" ? identity.betaProduct : identity.product;
}

export function dataDirFor(
  identity: BrandIdentity,
  channel: BrandChannel,
): string {
  return channel === "beta" ? identity.betaDataDir : identity.dataDir;
}

export function keychainFor(
  identity: BrandIdentity,
  channel: BrandChannel,
): string {
  return channel === "beta" ? identity.betaKeychain : identity.keychain;
}

export function bundleIdFor(
  identity: BrandIdentity,
  channel: BrandChannel,
): string {
  return channel === "beta" ? identity.betaBundleId : identity.bundleId;
}

/**
 * Resolves both the legacy and target bundle IDs so the transitional updater
 * can still identify the app while the rename is in progress.
 */
export function identityForBundleId(
  bundleId: string,
): { identity: BrandIdentity; channel: BrandChannel } | null {
  for (const identity of [legacyBrand, targetBrand]) {
    if (bundleId === identity.bundleId) return { identity, channel: "stable" };
    if (bundleId === identity.betaBundleId) {
      return { identity, channel: "beta" };
    }
  }
  return null;
}
