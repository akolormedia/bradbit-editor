//! Channel-scoped auto-update checks and installation.
//!
//! The Tauri updater validates the signature and SemVer ordering. Lukuma adds
//! one extra guard: the `channel` field in the manifest must match the channel
//! baked into the app identity, so a stable app can never install a beta build
//! (or the reverse). See `docs/UPDATER.md` for the contract.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;

pub const UPDATE_PROGRESS_EVENT: &str = "lukuma-update-progress";

/// The moving manifests live on the `updates` branch so the URL stays stable
/// across releases. The branch is written by the release workflow; the base
/// URL and bundle IDs come from `brand.rs` during the rename.
pub fn channel_from_bundle_id(bundle_id: &str) -> Option<&'static str> {
    crate::brand::channel_from_bundle_id(bundle_id).map(|(_, channel)| channel)
}

pub fn channel(app: &AppHandle) -> Result<&'static str, String> {
    let bundle_id = &app.config().identifier;
    channel_from_bundle_id(bundle_id)
        .ok_or_else(|| format!("Unsupported app identifier for updates: {bundle_id}"))
}

/// Builds `<base>/<channel>/latest.json` without duplicate slashes.
pub fn manifest_url(base: &str, channel: &str) -> String {
    format!("{}/{channel}/latest.json", base.trim_end_matches('/'))
}

/// Rejects manifests that do not carry the expected channel.
pub fn validate_manifest_channel(raw: &serde_json::Value, expected: &str) -> Result<(), String> {
    let found = raw.get("channel").and_then(|value| value.as_str());
    match found {
        Some(channel) if channel == expected => Ok(()),
        Some(channel) => Err(format!(
            "The update manifest is for the {channel} channel, but this app uses {expected}."
        )),
        None => Err("The update manifest does not declare a channel.".to_string()),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub available: bool,
    pub channel: String,
    pub current_version: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

#[derive(Default)]
pub struct UpdaterState {
    pending: Mutex<Option<Update>>,
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<UpdateInfo, String> {
    let channel = channel(&app)?;
    let current_version = app.package_info().version.to_string();
    let endpoint = manifest_url(crate::brand::updater_base_url(), channel);
    let url = Url::parse(&endpoint).map_err(|error| format!("Invalid updater URL: {error}"))?;

    let update = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| format!("Could not configure the updater: {error}"))?
        .build()
        .map_err(|error| format!("Could not start the updater: {error}"))?
        .check()
        .await
        .map_err(|error| format!("Could not check for updates: {error}"))?;

    let Some(update) = update else {
        if let Ok(mut pending) = state.pending.lock() {
            *pending = None;
        }
        return Ok(UpdateInfo {
            available: false,
            channel: channel.to_string(),
            current_version,
            version: None,
            notes: None,
            date: None,
        });
    };

    validate_manifest_channel(&update.raw_json, channel)?;

    let info = UpdateInfo {
        available: true,
        channel: channel.to_string(),
        current_version,
        version: Some(update.version.clone()),
        notes: update.body.clone(),
        date: update.date.map(|date| date.to_string()),
    };
    *state
        .pending
        .lock()
        .map_err(|_| "The updater state is unavailable.".to_string())? = Some(update);
    Ok(info)
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
    opencode: State<'_, crate::opencode::OpenCodeState>,
) -> Result<(), String> {
    let update = {
        let mut pending = state
            .pending
            .lock()
            .map_err(|_| "The updater state is unavailable.".to_string())?;
        pending
            .take()
            .ok_or_else(|| "No update has been checked yet.".to_string())?
    };

    let progress_app = app.clone();
    let mut downloaded: u64 = 0;
    let bytes = update
        .download(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ =
                    progress_app.emit(UPDATE_PROGRESS_EVENT, UpdateProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|error| format!("Could not download the update: {error}"))?;

    // The installer can replace the app bundle and relaunch it without going
    // through `restart_app`, so the runtime must stop before the install.
    opencode.stop();
    update
        .install(bytes)
        .map_err(|error| format!("Could not install the update: {error}"))
}

#[tauri::command]
pub fn restart_app(app: AppHandle, opencode: State<'_, crate::opencode::OpenCodeState>) {
    // Stop the bundled runtime before Tauri replaces the process, otherwise the
    // sidecar survives the restart with its old project and database handles.
    opencode.stop();
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn manifest_url_is_channel_scoped_and_stable() {
        assert_eq!(
            manifest_url("https://updates.example.com", "beta"),
            "https://updates.example.com/beta/latest.json"
        );
        assert_eq!(
            manifest_url("https://updates.example.com/", "stable"),
            "https://updates.example.com/stable/latest.json"
        );
    }

    #[test]
    fn manifest_channel_must_match_the_app_channel() {
        let beta = json!({ "channel": "beta", "version": "0.2.0-beta.1" });
        assert!(validate_manifest_channel(&beta, "beta").is_ok());
        assert!(validate_manifest_channel(&beta, "stable").is_err());
        assert!(validate_manifest_channel(&json!({ "version": "0.2.0" }), "stable").is_err());
        assert!(validate_manifest_channel(&json!({ "channel": "alpha" }), "stable").is_err());
    }

    #[test]
    fn progress_event_uses_the_lukuma_namespace() {
        assert_eq!(UPDATE_PROGRESS_EVENT, "lukuma-update-progress");
    }

    #[test]
    fn channel_comes_from_the_bundle_identifier() {
        assert_eq!(channel_from_bundle_id("com.bradbit.editor"), Some("stable"));
        assert_eq!(
            channel_from_bundle_id("com.bradbit.editor.beta"),
            Some("beta")
        );
        assert_eq!(channel_from_bundle_id("io.lukuma.text"), Some("stable"));
        assert_eq!(channel_from_bundle_id("io.lukuma.text.beta"), Some("beta"));
        assert_eq!(channel_from_bundle_id("com.example.other"), None);
    }
}
