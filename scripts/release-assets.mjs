#!/usr/bin/env node
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * GitHub replaces spaces in release asset names with dots. Rename local DMGs
 * before checksumming so `SHA256SUMS.txt` matches the published asset.
 */
export function releaseAssetName(fileName) {
  return path.basename(fileName).replaceAll(" ", ".");
}

export function updateArtifactName(productName, version) {
  return `${productName.replaceAll(" ", ".")}_${version}_universal.app.tar.gz`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === "--update-artifact") {
    console.log(updateArtifactName(args[1], args[2]));
  } else {
    for (const file of args) {
      console.log(releaseAssetName(file));
    }
  }
}
