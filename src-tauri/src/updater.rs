//! Channel-scoped auto-update checks and installation.
//!
//! The Tauri updater validates the signature and SemVer ordering. Bradbit adds
//! one extra guard: the `channel` field in the manifest must match the channel
//! baked into the app identity, so a stable app can never install a beta build
//! (or the reverse). See `docs/UPDATER.md` for the contract.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;

/// Moving manifests live on the `updates` branch so the URL stays stable
/// across releases. The branch is written by the release workflow.
const DEFAULT_UPDATER_BASE_URL: &str =
    "https://raw.githubusercontent.com/akolormedia/bradbit-editor/updates";

fn base_url() -> &'static str {
    option_env!("BRADBIT_UPDATER_BASE_URL").unwrap_or(DEFAULT_UPDATER_BASE_URL)
}

/// The channel is derived from the app identity, never from user input.
pub fn channel_from_bundle_id(bundle_id: &str) -> Option<&'static str> {
    match bundle_id {
        "com.bradbit.editor" => Some("stable"),
        "com.bradbit.editor.beta" => Some("beta"),
        _ => None,
    }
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
    let endpoint = manifest_url(base_url(), channel);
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
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress_app.emit(
                    "bradbit-update-progress",
                    UpdateProgress { downloaded, total },
                );
            },
            || {},
        )
        .await
        .map_err(|error| format!("Could not install the update: {error}"))
}

#[tauri::command]
pub fn restart_app(app: AppHandle) {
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
    fn channel_comes_from_the_bundle_identifier() {
        assert_eq!(
            channel_from_bundle_id("com.bradbit.editor"),
            Some("stable")
        );
        assert_eq!(
            channel_from_bundle_id("com.bradbit.editor.beta"),
            Some("beta")
        );
        assert_eq!(channel_from_bundle_id("com.example.other"), None);
    }
}
