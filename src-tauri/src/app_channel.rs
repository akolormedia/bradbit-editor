//! Stable/beta identity for data folders, Keychain items and the runtime.
//!
//! The release build sets `BRADBIT_CHANNEL=beta` for the beta bundle. Stable
//! builds keep the historical names so existing installations do not move.

use std::path::{Path, PathBuf};

pub fn channel() -> &'static str {
    option_env!("BRADBIT_CHANNEL").unwrap_or("stable")
}

pub fn is_beta() -> bool {
    channel() == "beta"
}

/// User-facing app name for the channel.
pub fn app_name_for(channel: &str) -> &'static str {
    if channel == "beta" {
        "Bradbit Editor Beta"
    } else {
        "Bradbit Editor"
    }
}

pub fn app_name() -> &'static str {
    app_name_for(channel())
}

/// Application Support folder name for the channel.
pub fn data_dir_name_for(channel: &str) -> &'static str {
    if channel == "beta" {
        "Bradbit Beta"
    } else {
        "Bradbit"
    }
}

pub fn data_dir_name() -> &'static str {
    data_dir_name_for(channel())
}

/// Keychain service for the channel. Stable keeps `bradbit`; beta gets its
/// own namespace so the two apps cannot read or overwrite each other's keys.
pub fn keychain_service_for(channel: &str) -> &'static str {
    if channel == "beta" {
        "bradbit.beta"
    } else {
        "bradbit"
    }
}

pub fn keychain_service() -> &'static str {
    keychain_service_for(channel())
}

/// XDG folders for the bundled `bradbit` runtime. They live under the app's
/// channel-specific data folder, next to settings and workspace state.
pub fn runtime_env(base: &Path) -> Vec<(String, String)> {
    let root = base.join("runtime");
    let path = |name: &str| -> String {
        root.join(name).to_string_lossy().into_owned()
    };
    vec![
        ("XDG_DATA_HOME".to_string(), path("data")),
        ("XDG_CONFIG_HOME".to_string(), path("config")),
        ("XDG_CACHE_HOME".to_string(), path("cache")),
        ("XDG_STATE_HOME".to_string(), path("state")),
    ]
}

pub fn runtime_root(base: &Path) -> PathBuf {
    base.join("runtime")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_and_beta_use_separate_app_data_names() {
        assert_eq!(app_name_for("stable"), "Bradbit Editor");
        assert_eq!(app_name_for("beta"), "Bradbit Editor Beta");
        assert_eq!(data_dir_name_for("stable"), "Bradbit");
        assert_eq!(data_dir_name_for("beta"), "Bradbit Beta");
        assert_ne!(
            data_dir_name_for("stable"),
            data_dir_name_for("beta")
        );
    }

    #[test]
    fn beta_has_its_own_keychain_namespace() {
        assert_eq!(keychain_service_for("stable"), "bradbit");
        assert_eq!(keychain_service_for("beta"), "bradbit.beta");
        assert_ne!(
            keychain_service_for("stable"),
            keychain_service_for("beta")
        );
    }

    #[test]
    fn runtime_env_is_isolated_under_the_channel_data_dir() {
        let base = Path::new("/tmp/Bradbit Beta");
        let env = runtime_env(base);
        let values: Vec<_> = env.iter().map(|(_, value)| value.as_str()).collect();
        assert_eq!(
            values.len(),
            4,
            "one folder per XDG environment variable"
        );
        assert!(values
            .iter()
            .all(|value| (*value).starts_with("/tmp/Bradbit Beta/runtime/")));
        assert_eq!(
            runtime_root(base).as_path(),
            Path::new("/tmp/Bradbit Beta/runtime")
        );
    }
}
