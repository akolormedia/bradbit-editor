# Updater channel contract

[Back to README](../README.md)

This document defines the update contract shared by the stable and beta apps. It is implemented in `src/updater/contract.ts` and covered by `src/updater/contract.test.ts`. The Tauri updater itself is integrated in `T-3.5.8`; until then, nothing in the app downloads or installs updates automatically.

## Why channels are separate

Stable and beta are separate applications with separate identities:

| | Stable | Beta |
|---|---|---|
| App | `Bradbit Editor` | `Bradbit Editor Beta` |
| Bundle ID | `com.bradbit.editor` | `com.bradbit.editor.beta` |
| Channel | `stable` | `beta` |
| Manifest | `<base>/stable/latest.json` | `<base>/beta/latest.json` |
| GitHub release | Latest | Pre-release |

The channel is derived from the **bundle identifier**, never from a settings toggle or a URL parameter. A stable install has no code path that can read, offer or install a beta update; the reverse is also true.

## Endpoint

The updater base URL is injected by the integration and must use HTTPS:

```ts
endpointForChannel("https://updates.example.com", "stable")
// https://updates.example.com/stable/latest.json
```

Each channel publishes its own manifest and artifacts. A single shared manifest with a `channel` filter is not enough because a bug in the filter would expose the wrong channel.

## Manifest

The formal schema lives in [`updater-manifest.schema.json`](updater-manifest.schema.json). Stable example:

```json
{
  "channel": "stable",
  "version": "0.1.1",
  "notes": "Fixes and small improvements.",
  "pub_date": "2026-12-04T12:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "signature": "<tauri-signature>",
      "url": "https://updates.example.com/stable/Bradbit-Editor-0.1.1-aarch64.app.tar.gz"
    },
    "darwin-x86_64": {
      "signature": "<tauri-signature>",
      "url": "https://updates.example.com/stable/Bradbit-Editor-0.1.1-x64.app.tar.gz"
    }
  }
}
```

Beta uses `"channel": "beta"`, a beta version such as `0.1.1-beta.2`, and the `/beta/` endpoint.

`version` is strict SemVer without a leading `v`. Build metadata is accepted and ignored when comparing versions. Numeric prerelease identifiers cannot have leading zeros (`alpha.01` is invalid).

## Decision rules

Before offering an update, the integration calls `decideUpdate` with the current version, the channel derived from the bundle ID, the channel of the endpoint in use, and the parsed manifest:

1. The endpoint channel must match the manifest channel (`endpoint-mismatch`).
2. The manifest channel must match the app channel (`channel-mismatch`).
3. The manifest version must be newer than the installed version (`not-newer`).
4. The manifest must contain the current platform key (`platform-missing`).

Only then may the signed artifact be handed to the Tauri updater. A stable version (`0.1.0`) compares as newer than its prerelease (`0.1.0-beta.1`), so the version check alone would allow it; the channel guard is what stops the beta app from consuming the stable manifest.

## Integration checklist for T-3.5.8

- [ ] Read the bundle identifier with `getIdentifier()` and resolve the channel with `channelFromBundleId`; fail closed on an unknown ID.
- [ ] Build the manifest URL with `endpointForChannel` from an HTTPS base configured at build time.
- [ ] Fetch `latest.json` with a short timeout and a size limit.
- [ ] Validate it with `parseUpdateManifest` before comparing versions.
- [ ] Pass the decision through `decideUpdate`; do not bypass it for "manual" update checks.
- [ ] Verify the Tauri artifact signature before installation.
- [ ] Keep `window.__TAURI_INTERNALS__` and the raw manifest out of the trust decision: the channel comes from the app identity, not from the response.
- [ ] Add an end-to-end test that a stable app rejects a beta manifest and a beta app rejects a stable deploy.
