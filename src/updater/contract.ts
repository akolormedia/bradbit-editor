import { identityForBundleId } from "../brand";

export type UpdateChannel = "stable" | "beta";

export interface UpdatePlatform {
  signature: string;
  url: string;
}

/**
 * Bradbit's updater manifest. The standard Tauri fields are `version`, `notes`,
 * `pub_date` and `platforms`; `channel` is the explicit guard that prevents a
 * stable app from installing a beta build (or the reverse).
 */
export interface UpdateManifest {
  channel: UpdateChannel;
  version: string;
  notes?: string;
  pubDate?: string;
  platforms: Record<string, UpdatePlatform>;
}

export type UpdateRejection =
  | "channel-mismatch"
  | "endpoint-mismatch"
  | "not-newer"
  | "platform-missing";

export interface UpdateDecision {
  allowed: boolean;
  reason?: UpdateRejection;
  manifest?: UpdateManifest;
  platform?: string;
}

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/**
 * The channel is derived from the app identity, never from user input.
 * Both the legacy Bradbit and target Lukuma bundle IDs are recognized during
 * the rename; an unknown identifier fails closed.
 */
export function channelFromBundleId(bundleId: string): UpdateChannel | null {
  return identityForBundleId(bundleId)?.channel ?? null;
}

/** Builds the channel-specific manifest URL from a configurable HTTPS base. */
export function endpointForChannel(
  baseUrl: string,
  channel: UpdateChannel,
): string {
  const url = new URL(baseUrl);
  if (url.protocol !== "https:") {
    throw new Error("The updater base URL must use HTTPS");
  }
  const prefix = url.pathname.replace(/\/+$/, "");
  url.pathname = `${prefix}/${channel}/latest.json`.replace(/\/{2,}/g, "/");
  return url.toString();
}

export function parseSemVer(value: string): SemVer {
  const match = SEMVER.exec(value.trim());
  if (!match) throw new Error(`Invalid SemVer version: ${value}`);
  const prerelease = match[4] ? match[4].split(".") : [];
  if (
    prerelease.some(
      (part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith("0"),
    )
  ) {
    throw new Error(`Invalid SemVer prerelease: ${value}`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  };
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) {
    if (left.length === right.length) return 0;
    return left.length === 0 ? 1 : -1;
  }
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      // SemVer numeric identifiers are unbounded; BigInt avoids precision loss.
      const leftNumber = BigInt(a);
      const rightNumber = BigInt(b);
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
      continue;
    }
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    // SemVer compares identifiers by ASCII order, not locale collation.
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

/** SemVer comparison; build metadata is ignored. */
export function compareVersions(left: string, right: string): number {
  const a = parseSemVer(left);
  const b = parseSemVer(right);
  const core =
    a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  if (core !== 0) return core < 0 ? -1 : 1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`The updater manifest needs ${label}`);
  }
  return value.trim();
}

function requiredUrl(value: unknown, label: string): string {
  const text = requiredString(value, label);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`The updater manifest needs a valid ${label}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`The updater manifest ${label} must use HTTPS`);
  }
  return text;
}

export function parseUpdateManifest(value: unknown): UpdateManifest {
  if (!isRecord(value)) throw new Error("The updater manifest must be an object");
  const channel = value.channel;
  if (channel !== "stable" && channel !== "beta") {
    throw new Error("The updater manifest needs channel stable or beta");
  }
  const version = requiredString(value.version, "version");
  parseSemVer(version);
  if (!isRecord(value.platforms) || Object.keys(value.platforms).length === 0) {
    throw new Error("The updater manifest needs at least one platform");
  }
  const platforms: Record<string, UpdatePlatform> = {};
  for (const [name, raw] of Object.entries(value.platforms)) {
    if (!isRecord(raw)) {
      throw new Error(`The updater platform ${name} must be an object`);
    }
    platforms[name] = {
      signature: requiredString(raw.signature, `signature for ${name}`),
      url: requiredUrl(raw.url, `URL for ${name}`),
    };
  }
  const notes = value.notes;
  if (notes !== undefined && typeof notes !== "string") {
    throw new Error("The updater manifest notes must be a string");
  }
  const pubDate = value.pub_date ?? value.pubDate;
  if (pubDate !== undefined && typeof pubDate !== "string") {
    throw new Error("The updater manifest pub_date must be a string");
  }
  return {
    channel,
    version,
    ...(notes ? { notes } : {}),
    ...(pubDate ? { pubDate } : {}),
    platforms,
  };
}

/** Stable only installs stable; beta only installs beta. */
export function decideUpdate(request: {
  currentVersion: string;
  currentChannel: UpdateChannel;
  endpointChannel?: UpdateChannel;
  manifest: UpdateManifest;
  platform: string;
}): UpdateDecision {
  if (
    request.endpointChannel &&
    request.manifest.channel !== request.endpointChannel
  ) {
    return { allowed: false, reason: "endpoint-mismatch" };
  }
  if (request.manifest.channel !== request.currentChannel) {
    return { allowed: false, reason: "channel-mismatch" };
  }
  if (!isNewerVersion(request.manifest.version, request.currentVersion)) {
    return { allowed: false, reason: "not-newer" };
  }
  if (!request.manifest.platforms[request.platform]) {
    return { allowed: false, reason: "platform-missing" };
  }
  return {
    allowed: true,
    manifest: request.manifest,
    platform: request.platform,
  };
}

export function platformKeyForArch(arch: "arm64" | "x64"): string {
  return arch === "arm64" ? "darwin-aarch64" : "darwin-x86_64";
}
