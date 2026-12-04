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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const file of process.argv.slice(2)) {
    console.log(releaseAssetName(file));
  }
}
