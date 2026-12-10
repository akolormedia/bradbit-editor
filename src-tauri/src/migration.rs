//! One-time Bradbit → Lukuma migration.
//!
//! Migration is deliberately copy-only: the legacy app data, Keychain items
//! and project folders stay untouched so the user can roll back. The target
//! app activates this module in T-3.22.4; until then the commands refuse to
//! run because the active identity is still `legacy`.

use crate::brand;
use crate::github::secrets::{OsKeychain, SecretStore, GITHUB_TOKEN_ACCOUNT};
use crate::settings::AppSettings;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MARKER_FILE: &str = "migrated-from-bradbit.json";

/// Only copy data that belongs to the app. Runtime caches, logs and unknown
/// files are intentionally left behind.
const DATA_ENTRIES: &[&str] = &[
    "settings.json",
    "recent-projects.json",
    "workspace-state.json",
    "agent-language.md",
    "templates",
    "skills",
    "welcome-workspace",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationStatus {
    pub legacy_available: bool,
    pub target_available: bool,
    pub migrated: bool,
    pub marker_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    pub source: String,
    pub target: String,
    pub copied: u64,
    pub skipped: u64,
    pub already_migrated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrationMarker {
    source: String,
    target: String,
    migrated_at: String,
    copied: u64,
    skipped: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeychainMigrationReport {
    pub copied: u64,
    pub skipped: u64,
}

/// The migration commands are only valid once the app identity is Lukuma.
/// Tests exercise the inner functions directly with temporary directories.
pub fn migration_enabled() -> bool {
    brand::ACTIVE == "target"
}

fn config_base() -> Result<PathBuf, String> {
    dirs::config_dir().ok_or_else(|| "Configuration directory not found".to_string())
}

fn data_dirs(base: &Path, channel: &str) -> (PathBuf, PathBuf) {
    let legacy = base.join(brand::data_dir_name_for(&brand::LEGACY, channel));
    let target = base.join(brand::data_dir_name_for(&brand::TARGET, channel));
    (legacy, target)
}

fn marker_path(target: &Path) -> PathBuf {
    target.join(MARKER_FILE)
}

pub fn data_migration_status_in(base: &Path, channel: &str) -> MigrationStatus {
    let (legacy, target) = data_dirs(base, channel);
    let marker = marker_path(&target);
    MigrationStatus {
        legacy_available: legacy.is_dir(),
        target_available: target.is_dir(),
        migrated: marker.is_file(),
        marker_path: marker.to_string_lossy().into_owned(),
    }
}

pub fn data_migration_status(channel: &str) -> Result<MigrationStatus, String> {
    Ok(data_migration_status_in(&config_base()?, channel))
}

/// Copies the app data that can be moved without losing rollback. Existing
/// target files win; nothing in the legacy folder is deleted.
pub fn migrate_data_in(base: &Path, channel: &str) -> Result<MigrationReport, String> {
    let (source, target) = data_dirs(base, channel);
    let marker = marker_path(&target);
    let mut report = MigrationReport {
        source: source.to_string_lossy().into_owned(),
        target: target.to_string_lossy().into_owned(),
        copied: 0,
        skipped: 0,
        already_migrated: marker.is_file(),
    };
    if report.already_migrated || !source.is_dir() {
        return Ok(report);
    }

    fs::create_dir_all(&target)
        .map_err(|error| format!("Could not create the Lukuma data folder: {error}"))?;
    for entry in DATA_ENTRIES {
        copy_entry(
            &source.join(entry),
            &target.join(entry),
            &mut report.copied,
            &mut report.skipped,
        )?;
    }

    let migrated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string());
    let marker_data = MigrationMarker {
        source: report.source.clone(),
        target: report.target.clone(),
        migrated_at,
        copied: report.copied,
        skipped: report.skipped,
    };
    let json = serde_json::to_string_pretty(&marker_data)
        .map_err(|error| format!("Could not serialize the migration marker: {error}"))?;
    fs::write(&marker, json)
        .map_err(|error| format!("Could not write the migration marker: {error}"))?;
    Ok(report)
}

pub fn migrate_data(channel: &str) -> Result<MigrationReport, String> {
    migrate_data_in(&config_base()?, channel)
}

fn copy_entry(
    source: &Path,
    target: &Path,
    copied: &mut u64,
    skipped: &mut u64,
) -> Result<(), String> {
    let metadata = match fs::symlink_metadata(source) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("Could not inspect {}: {error}", source.display())),
    };

    if metadata.file_type().is_symlink() {
        *skipped += 1;
        return Ok(());
    }

    if metadata.is_dir() {
        if target.exists() && !target.is_dir() {
            *skipped += 1;
            return Ok(());
        }
        fs::create_dir_all(target)
            .map_err(|error| format!("Could not create {}: {error}", target.display()))?;
        let mut entries = fs::read_dir(source)
            .map_err(|error| format!("Could not read {}: {error}", source.display()))?
            .filter_map(Result::ok)
            .collect::<Vec<_>>();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            copy_entry(
                &entry.path(),
                &target.join(entry.file_name()),
                copied,
                skipped,
            )?;
        }
        return Ok(());
    }

    if !metadata.is_file() {
        *skipped += 1;
        return Ok(());
    }
    if target.exists() {
        *skipped += 1;
        return Ok(());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create {}: {error}", parent.display()))?;
    }
    fs::copy(source, target).map_err(|error| {
        format!(
            "Could not copy {} to {}: {error}",
            source.display(),
            target.display()
        )
    })?;
    *copied += 1;
    Ok(())
}

/// Accounts copied from the legacy Keychain: the GitHub token plus every
/// configured BYOK provider. Provider ids are read from the app settings.
pub fn migration_accounts(settings: &AppSettings) -> Vec<String> {
    let mut accounts = BTreeSet::new();
    accounts.insert(GITHUB_TOKEN_ACCOUNT.to_string());
    for provider in &settings.byok_providers {
        if !provider.id.trim().is_empty() {
            accounts.insert(format!("{}{}", crate::byok::ACCOUNT_PREFIX, provider.id));
        }
    }
    accounts.into_iter().collect()
}

pub fn migrate_keychain_with_stores(
    legacy: &dyn SecretStore,
    target: &dyn SecretStore,
    accounts: &[String],
) -> Result<KeychainMigrationReport, String> {
    let mut report = KeychainMigrationReport {
        copied: 0,
        skipped: 0,
    };
    for account in accounts {
        let existing = target
            .get(account)
            .map_err(|error| format!("Could not read the target Keychain item: {error}"))?;
        if existing.is_some() {
            report.skipped += 1;
            continue;
        }
        let legacy_secret = legacy
            .get(account)
            .map_err(|error| format!("Could not read the legacy Keychain item: {error}"))?;
        match legacy_secret {
            Some(secret) => {
                target.set(account, &secret).map_err(|error| {
                    format!("Could not write the target Keychain item: {error}")
                })?;
                report.copied += 1;
            }
            None => report.skipped += 1,
        }
    }
    Ok(report)
}

pub fn migrate_keychain(
    channel: &str,
    settings: &AppSettings,
) -> Result<KeychainMigrationReport, String> {
    let legacy = OsKeychain::with_service(brand::keychain_service_for(&brand::LEGACY, channel));
    let target = OsKeychain::with_service(brand::keychain_service_for(&brand::TARGET, channel));
    migrate_keychain_with_stores(&legacy, &target, &migration_accounts(settings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::secrets::MemorySecretStore;
    use crate::settings::ByokProvider;
    use tempfile::TempDir;

    fn write(path: &Path, content: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, content).unwrap();
    }

    fn provider(id: &str) -> ByokProvider {
        ByokProvider {
            id: id.to_string(),
            name: id.to_string(),
            kind: "deepseek".to_string(),
            base_url: None,
            model: None,
            env_var: "DEEPSEEK_API_KEY".to_string(),
        }
    }

    #[test]
    fn copies_known_data_without_deleting_the_legacy_folder() {
        let base = TempDir::new().unwrap();
        let source = base.path().join("Bradbit");
        write(&source.join("settings.json"), r#"{"language":"es"}"#);
        write(&source.join("recent-projects.json"), "[]");
        write(
            &source.join("templates/mi-plantilla/README.md"),
            "# plantilla",
        );
        write(&source.join("skills/review/SKILL.md"), "# skill");
        write(&source.join("agent-language.md"), "Spanish");
        write(&source.join("runtime/cache/ignored.bin"), "cache");
        write(&source.join("unknown.txt"), "ignore me");

        let report = migrate_data_in(base.path(), "stable").unwrap();
        let target = base.path().join("Lukuma Text Editor");
        assert_eq!(report.copied, 5);
        assert!(!report.already_migrated);
        assert_eq!(
            fs::read_to_string(target.join("settings.json")).unwrap(),
            r#"{"language":"es"}"#
        );
        assert!(target.join("templates/mi-plantilla/README.md").is_file());
        assert!(target.join("skills/review/SKILL.md").is_file());
        assert!(target.join("agent-language.md").is_file());
        assert!(!target.join("runtime").exists());
        assert!(!target.join("unknown.txt").exists());
        assert!(source.join("settings.json").is_file());
        assert!(marker_path(&target).is_file());

        let second = migrate_data_in(base.path(), "stable").unwrap();
        assert!(second.already_migrated);
        assert_eq!(second.copied, 0);
    }

    #[test]
    fn existing_target_files_win_and_beta_uses_beta_folders() {
        let base = TempDir::new().unwrap();
        let source = base.path().join("Bradbit Beta");
        let target = base.path().join("Lukuma Text Editor Beta");
        write(&source.join("settings.json"), "legacy");
        write(&target.join("settings.json"), "target");
        write(&source.join("templates/a.md"), "a");

        let report = migrate_data_in(base.path(), "beta").unwrap();
        assert_eq!(
            fs::read_to_string(target.join("settings.json")).unwrap(),
            "target"
        );
        assert!(target.join("templates/a.md").is_file());
        assert!(!report.already_migrated);
    }

    #[test]
    fn status_reports_legacy_target_and_marker() {
        let base = TempDir::new().unwrap();
        let status = data_migration_status_in(base.path(), "stable");
        assert!(!status.legacy_available);
        assert!(!status.target_available);
        assert!(!status.migrated);

        write(&base.path().join("Bradbit/settings.json"), "{}");
        migrate_data_in(base.path(), "stable").unwrap();
        let status = data_migration_status_in(base.path(), "stable");
        assert!(status.legacy_available);
        assert!(status.target_available);
        assert!(status.migrated);
    }

    #[test]
    fn keychain_migration_copies_missing_items_and_preserves_existing_ones() {
        let legacy = MemorySecretStore::default();
        let target = MemorySecretStore::default();
        legacy.set("github", "legacy-token").unwrap();
        legacy.set("byok:deepseek", "legacy-key").unwrap();
        legacy.set("byok:openai", "legacy-openai").unwrap();
        target.set("byok:openai", "target-openai").unwrap();

        let accounts = vec![
            "github".to_string(),
            "byok:deepseek".to_string(),
            "byok:openai".to_string(),
            "byok:missing".to_string(),
        ];
        let report = migrate_keychain_with_stores(&legacy, &target, &accounts).unwrap();
        assert_eq!(report.copied, 2);
        assert_eq!(report.skipped, 2);
        assert_eq!(
            target.get("github").unwrap().as_deref(),
            Some("legacy-token")
        );
        assert_eq!(
            target.get("byok:deepseek").unwrap().as_deref(),
            Some("legacy-key")
        );
        assert_eq!(
            target.get("byok:openai").unwrap().as_deref(),
            Some("target-openai")
        );
        assert_eq!(
            legacy.get("github").unwrap().as_deref(),
            Some("legacy-token")
        );
        assert_eq!(target.get("byok:missing").unwrap(), None);
    }

    #[test]
    fn accounts_include_github_and_configured_providers() {
        let settings = AppSettings {
            byok_providers: vec![provider("deepseek"), provider("openai")],
            ..Default::default()
        };
        assert_eq!(
            migration_accounts(&settings),
            vec![
                "byok:deepseek".to_string(),
                "byok:openai".to_string(),
                "github".to_string()
            ]
        );
    }

    #[test]
    fn migration_is_disabled_until_the_lukuma_identity_is_active() {
        assert!(!migration_enabled());
    }
}
