#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function channelFor(version) {
  if (version.includes("-alpha.")) return "alpha";
  if (version.includes("-beta.")) return "beta";
  if (version.includes("-")) return "beta";
  return "stable";
}

export function resolveReleaseMeta({
  tag = "",
  refType = "",
  refName = "",
  channel = "auto",
  eventName = "",
  dryRun = false,
  fileVersion,
} = {}) {
  if (!fileVersion) {
    throw new Error("versions.json does not contain an editor version");
  }
  const resolvedTag = tag.trim() || (refType === "tag" ? refName : `lukuma-v${fileVersion}`);
  const versionTag = resolvedTag.startsWith("lukuma-") ? resolvedTag.slice("lukuma-".length) : resolvedTag;
  if (!/^v\d/.test(versionTag)) {
    throw new Error(`Release tags must start with v or lukuma-v (found ${resolvedTag || "empty"})`);
  }
  const version = versionTag.slice(1);
  if (version !== fileVersion) {
    throw new Error(
      `Tag ${resolvedTag} does not match versions.json editor ${fileVersion}`,
    );
  }
  const resolvedChannel =
    channel && channel !== "auto" ? channel : channelFor(version);
  return {
    tag: resolvedTag,
    version,
    channel: resolvedChannel,
    publish: !dryRun && eventName === "push",
  };
}

export function readFileVersion(root = process.cwd()) {
  const raw = JSON.parse(
    readFileSync(resolve(root, "versions.json"), "utf8"),
  );
  return raw.editor;
}

function parseBoolean(value) {
  return value === true || value === "true" || value === "1";
}

export function main(env = process.env) {
  try {
    const meta = resolveReleaseMeta({
      tag: env.INPUT_TAG ?? "",
      refType: env.GITHUB_REF_TYPE ?? "",
      refName: env.GITHUB_REF_NAME ?? "",
      channel: env.INPUT_CHANNEL ?? "auto",
      eventName: env.GITHUB_EVENT_NAME ?? "",
      dryRun: parseBoolean(env.DRY_RUN),
      fileVersion: readFileVersion(),
    });
    console.log(`tag=${meta.tag}`);
    console.log(`version=${meta.version}`);
    console.log(`channel=${meta.channel}`);
    console.log(`publish=${meta.publish ? "true" : "false"}`);
    console.error(
      `Version ${meta.version} on channel ${meta.channel} (publish: ${meta.publish})`,
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
