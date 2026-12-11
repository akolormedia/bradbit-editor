# Updater channels

[Back to README](../README.md)

Lukuma uses the Tauri updater with one manifest per channel. The Rust integration lives in `src-tauri/src/updater.rs`; the shared TypeScript contract lives in `src/updater/contract.ts`.

## Why channels are separate

Stable and beta are separate applications with separate identities:

| | Stable | Beta |
|---|---|---|
| App | `Lukuma Text Editor` | `Lukuma Text Editor Beta` |
| Bundle ID | `io.lukuma.text` | `io.lukuma.text.beta` |
| Channel | `stable` | `beta` |
| Manifest | `updates/stable/latest.json` | `updates/beta/latest.json` |
| GitHub release | Latest | Pre-release |

The channel is derived from the **bundle identifier**, never from a settings toggle or a URL parameter. A stable install has no code path that can read, offer or install a beta update; the reverse is also true. Alpha builds use the stable identity and therefore consult the stable manifest.

## Endpoint

The manifests are served from the `updates` branch of the repository, which the release workflow updates after publishing a release:

```text
https://raw.githubusercontent.com/akolormedia/lukuma-editor/updates/stable/latest.json
https://raw.githubusercontent.com/akolormedia/lukuma-editor/updates/beta/latest.json
```

The base URL can be overridden at build time with `LUKUMA_UPDATER_BASE_URL` for testing; `BRADBIT_UPDATER_BASE_URL` remains a legacy alias. Production URLs must use HTTPS.

Each channel publishes its own manifest and artifacts. A single shared manifest with a `channel` filter is not enough because a bug in the filter would expose the wrong channel.

## Manifest

The formal schema lives in [`updater-manifest.schema.json`](updater-manifest.schema.json). Beta example:

```json
{
  "channel": "beta",
  "version": "0.2.0-beta.1",
  "notes": "Fixes and polish.",
  "pub_date": "2026-12-05T12:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "signature": "<tauri-signature>",
      "url": "https://github.com/akolormedia/lukuma-editor/releases/download/lukuma-v0.2.0-beta.1/Lukuma.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz"
    },
    "darwin-x86_64": {
      "signature": "<tauri-signature>",
      "url": "https://github.com/akolormedia/lukuma-editor/releases/download/lukuma-v0.2.0-beta.1/Lukuma.Editor.Beta_0.2.0-beta.1_universal.app.tar.gz"
    }
  }
}
```

The app is universal, so both platform keys point to the same signed archive. Stable uses `"channel": "stable"`, a version such as `0.2.0`, and the `Lukuma.Editor_...` asset.

`version` is strict SemVer without a leading `v`. Build metadata is accepted and ignored when comparing versions. Numeric prerelease identifiers cannot have leading zeros (`alpha.01` is invalid).

## Decision rules

When the user chooses **Check for Updates…**, the Rust backend:

1. Reads the bundle identifier and resolves `stable` or `beta`; an unknown identifier fails closed.
2. Builds the channel manifest URL and asks the Tauri updater to check it.
3. Rejects the manifest if its `channel` field does not match the app channel.
4. Only returns an update if the Tauri updater accepted the SemVer ordering and the platform entry.
5. Hands the update to the user; the signed artifact is downloaded and installed only after confirmation.

The TypeScript `decideUpdate` helper mirrors the same precedence for tests and future clients: endpoint mismatch, channel mismatch, not-newer, platform-missing. A stable version (`0.2.0`) compares as newer than its prerelease (`0.2.0-beta.1`), but the beta app refuses it because the manifest channel is `stable`.

## Signing

Update artifacts are signed with the Tauri minisign key. The public key is committed in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`. The private key and password are stored in:

- GitHub Actions secrets: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- The maintainer's macOS Keychain: service `lukuma.updater`, accounts `private-key`, `password` and `public-key`. The old `bradbit.updater` items are kept as a backup after the rename.

Losing the private key means already-installed apps cannot verify future updates. Keep the Keychain item backed up.

## Release artifacts

The release workflow builds with `src-tauri/tauri.updater.conf.json`, which enables `createUpdaterArtifacts`. Each release publishes:

- the universal DMG;
- `Lukuma.Editor[.Beta]_<version>_universal.app.tar.gz`;
- the matching `.sig`;
- `SHA256SUMS.txt` covering the DMG and archive;
- `latest.json` for the release.

After publishing, the workflow copies `latest.json` to `updates/<channel>/latest.json`. Stable releases also become GitHub Latest; beta releases stay Pre-releases.

## Integration checklist

- [x] Resolve the channel from the bundle identifier and fail closed on an unknown ID.
- [x] Build the manifest URL from the channel-specific base.
- [x] Validate the manifest `channel` before installing.
- [x] Use the Tauri updater for SemVer comparison, signature verification and install.
- [x] Show version, notes and download progress in the app.
- [x] Keep the trust decision out of the webview: the channel comes from the app identity, not from the response.
- [x] Publish signed artifacts and channel manifests from the release workflow.
- [ ] Complete an end-to-end update from a published beta to the next beta or stable, including a project-integrity check and rollback.
