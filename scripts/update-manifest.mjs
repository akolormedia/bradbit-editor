#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { channelFor } from "./release-meta.mjs";

export const REPOSITORY_URL = "https://github.com/akolormedia/lukuma-editor";

export function buildUpdateManifest({
  channel,
  version,
  notes = "",
  publishedAt,
  artifactName,
  signature,
  tag,
  repositoryUrl = REPOSITORY_URL,
}) {
  if (channel !== "stable" && channel !== "beta") {
    throw new Error(`Unsupported update channel: ${channel}`);
  }
  if (!version || /^v/.test(version)) {
    throw new Error(`Update version must not include a leading v: ${version}`);
  }
  if (channelFor(version) !== channel) {
    throw new Error(
      `Version ${version} does not belong to the ${channel} channel`,
    );
  }
  if (!artifactName || /\s/.test(artifactName)) {
    throw new Error("The update artifact name must not contain spaces");
  }
  if (!signature || !signature.trim()) {
    throw new Error("The update artifact signature is empty");
  }
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) {
    throw new Error(`Invalid publication date: ${publishedAt}`);
  }

  const releaseTag = tag?.trim() || `lukuma-v${version}`;
  if (!/^(lukuma-)?v\d/.test(releaseTag)) {
    throw new Error(`Update tag must start with v or lukuma-v: ${releaseTag}`);
  }
  const url = `${repositoryUrl.replace(/\/+$/, "")}/releases/download/${releaseTag}/${artifactName}`;
  const platform = {
    signature: signature.trim(),
    url,
  };

  return {
    channel,
    version,
    notes: notes.trim(),
    pub_date: new Date(publishedAt).toISOString(),
    platforms: {
      "darwin-aarch64": platform,
      "darwin-x86_64": platform,
    },
  };
}

function argument(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

export function main(argv = process.argv.slice(2)) {
  try {
    const notesFile = argument(argv, "--notes-file");
    const signatureFile = argument(argv, "--signature-file");
    const output = argument(argv, "--output") ?? "latest.json";
    const notes = notesFile ? readFileSync(notesFile, "utf8") : "";
    const signature = signatureFile
      ? readFileSync(signatureFile, "utf8")
      : "";
    const manifest = buildUpdateManifest({
      channel: argument(argv, "--channel"),
      version: argument(argv, "--version"),
      notes,
      publishedAt: argument(argv, "--published-at") ?? new Date().toISOString(),
      artifactName: argument(argv, "--artifact-name"),
      signature,
      tag: argument(argv, "--tag"),
    });
    writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(
      `Wrote ${output} for ${manifest.channel} ${manifest.version} (${Object.keys(
        manifest.platforms,
      ).join(", ")})`,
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
