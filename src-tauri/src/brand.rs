//! Canonical product identity and compatibility names.
//!
//! `brand.json` at the repository root is the cross-language source of truth.
//! These constants are checked against it by the tests. `ACTIVE` selects the
//! identity currently written by the app; it flips from `legacy` to `target`
//! during T-3.22.4 without changing this module's API.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Identity {
    pub brand: &'static str,
    pub product: &'static str,
    pub beta_product: &'static str,
    pub bundle_id: &'static str,
    pub beta_bundle_id: &'static str,
    pub data_dir: &'static str,
    pub beta_data_dir: &'static str,
    pub keychain: &'static str,
    pub beta_keychain: &'static str,
    pub updater_keychain: &'static str,
    pub channel_env: &'static str,
    pub updater_base_env: &'static str,
    pub cli: &'static str,
    pub sidecar: &'static str,
    pub kit_manifest: &'static str,
    pub kit_dir: &'static str,
    pub package_name: &'static str,
    pub cargo_package: &'static str,
    pub cargo_lib: &'static str,
    pub binary: &'static str,
    pub repository: &'static str,
    pub cli_repository: &'static str,
    pub updater_base_url: &'static str,
    pub author_fallback: &'static str,
    pub docs_repository: &'static str,
}

pub const LEGACY: Identity = Identity {
    brand: "Bradbit",
    product: "Bradbit Editor",
    beta_product: "Bradbit Editor Beta",
    bundle_id: "com.bradbit.editor",
    beta_bundle_id: "com.bradbit.editor.beta",
    data_dir: "Bradbit",
    beta_data_dir: "Bradbit Beta",
    keychain: "bradbit",
    beta_keychain: "bradbit.beta",
    updater_keychain: "bradbit.updater",
    channel_env: "BRADBIT_CHANNEL",
    updater_base_env: "BRADBIT_UPDATER_BASE_URL",
    cli: "bradbit",
    sidecar: "bradbit",
    kit_manifest: "bradbit-kit.json",
    kit_dir: ".bradbit",
    package_name: "bradbit-editor",
    cargo_package: "bradbit-editor",
    cargo_lib: "bradbit_editor_lib",
    binary: "bradbit-editor",
    repository: "akolormedia/bradbit-editor",
    cli_repository: "akolormedia/bradbit-cli",
    updater_base_url: "https://raw.githubusercontent.com/akolormedia/bradbit-editor/updates",
    author_fallback: "Bradbit Writer <writer@bradbit.local>",
    docs_repository: "akolormedia/bradbit-project",
};

pub const TARGET: Identity = Identity {
    brand: "Lukuma",
    product: "Lukuma Text Editor",
    beta_product: "Lukuma Text Editor Beta",
    bundle_id: "io.lukuma.text",
    beta_bundle_id: "io.lukuma.text.beta",
    data_dir: "Lukuma Text Editor",
    beta_data_dir: "Lukuma Text Editor Beta",
    keychain: "io.lukuma.text",
    beta_keychain: "io.lukuma.text.beta",
    updater_keychain: "lukuma.updater",
    channel_env: "LUKUMA_CHANNEL",
    updater_base_env: "LUKUMA_UPDATER_BASE_URL",
    // The CLI/sidecar binary is renamed in T-3.22.6. Keep the legacy names
    // while the app identity switches so the bundled runtime still resolves.
    cli: "bradbit",
    sidecar: "bradbit",
    kit_manifest: "lukuma-kit.json",
    kit_dir: ".lukuma",
    package_name: "lukuma-editor",
    cargo_package: "lukuma-editor",
    cargo_lib: "lukuma_editor_lib",
    binary: "lukuma-editor",
    repository: "akolormedia/lukuma-editor",
    cli_repository: "akolormedia/bradbit-cli",
    updater_base_url: "https://raw.githubusercontent.com/akolormedia/lukuma-editor/updates",
    author_fallback: "Lukuma Writer <writer@lukuma.local>",
    docs_repository: "akolormedia/lukuma-project",
};

/// The identity currently written by the app.
pub const ACTIVE: &str = "target";

pub fn active() -> &'static Identity {
    if ACTIVE == "target" {
        &TARGET
    } else {
        &LEGACY
    }
}

pub fn app_name_for(identity: &Identity, channel: &str) -> &'static str {
    if channel == "beta" {
        identity.beta_product
    } else {
        identity.product
    }
}

pub fn app_name_for_channel(channel: &str) -> &'static str {
    app_name_for(active(), channel)
}

pub fn data_dir_name_for(identity: &Identity, channel: &str) -> &'static str {
    if channel == "beta" {
        identity.beta_data_dir
    } else {
        identity.data_dir
    }
}

pub fn data_dir_name_for_channel(channel: &str) -> &'static str {
    data_dir_name_for(active(), channel)
}

pub fn keychain_service_for(identity: &Identity, channel: &str) -> &'static str {
    if channel == "beta" {
        identity.beta_keychain
    } else {
        identity.keychain
    }
}

pub fn keychain_service_for_channel(channel: &str) -> &'static str {
    keychain_service_for(active(), channel)
}

/// Reads the active channel env first, then the other name as a compatibility
/// alias. Only the channel is read; the bundle identity remains build-time.
pub fn channel() -> &'static str {
    let legacy = option_env!("BRADBIT_CHANNEL");
    let target = option_env!("LUKUMA_CHANNEL");
    let selected = if ACTIVE == "target" {
        target.or(legacy)
    } else {
        legacy.or(target)
    };
    selected.unwrap_or("stable")
}

pub fn updater_base_url() -> &'static str {
    let legacy = option_env!("BRADBIT_UPDATER_BASE_URL");
    let target = option_env!("LUKUMA_UPDATER_BASE_URL");
    let selected = if ACTIVE == "target" {
        target.or(legacy)
    } else {
        legacy.or(target)
    };
    selected.unwrap_or(active().updater_base_url)
}

/// Recognizes both identities so the transitional updater can identify an app
/// during the rename.
pub fn channel_from_bundle_id(bundle_id: &str) -> Option<(&'static Identity, &'static str)> {
    if bundle_id == LEGACY.bundle_id || bundle_id == TARGET.bundle_id {
        Some((active_for_id(bundle_id), "stable"))
    } else if bundle_id == LEGACY.beta_bundle_id || bundle_id == TARGET.beta_bundle_id {
        Some((active_for_id(bundle_id), "beta"))
    } else {
        None
    }
}

fn active_for_id(bundle_id: &str) -> &'static Identity {
    if bundle_id == TARGET.bundle_id || bundle_id == TARGET.beta_bundle_id {
        &TARGET
    } else {
        &LEGACY
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn assert_identity(json: &Value, identity: &Identity) {
        let pairs = [
            ("brand", identity.brand),
            ("product", identity.product),
            ("betaProduct", identity.beta_product),
            ("bundleId", identity.bundle_id),
            ("betaBundleId", identity.beta_bundle_id),
            ("dataDir", identity.data_dir),
            ("betaDataDir", identity.beta_data_dir),
            ("keychain", identity.keychain),
            ("betaKeychain", identity.beta_keychain),
            ("updaterKeychain", identity.updater_keychain),
            ("channelEnv", identity.channel_env),
            ("updaterBaseEnv", identity.updater_base_env),
            ("cli", identity.cli),
            ("sidecar", identity.sidecar),
            ("kitManifest", identity.kit_manifest),
            ("kitDir", identity.kit_dir),
            ("packageName", identity.package_name),
            ("cargoPackage", identity.cargo_package),
            ("cargoLib", identity.cargo_lib),
            ("binary", identity.binary),
            ("repository", identity.repository),
            ("cliRepository", identity.cli_repository),
            ("updaterBaseUrl", identity.updater_base_url),
            ("authorFallback", identity.author_fallback),
            ("docsRepository", identity.docs_repository),
        ];
        for (field, expected) in pairs {
            assert_eq!(
                json.get(field).and_then(Value::as_str),
                Some(expected),
                "brand.json field {field}"
            );
        }
    }

    #[test]
    fn rust_constants_match_brand_json() {
        let json: Value =
            serde_json::from_str(include_str!("../../brand.json")).expect("valid brand.json");
        assert_eq!(
            json.get("active").and_then(Value::as_str),
            Some(ACTIVE),
            "brand.json active mode"
        );
        assert_identity(&json["legacy"], &LEGACY);
        assert_identity(&json["target"], &TARGET);
    }

    #[test]
    fn active_identity_is_lukuma() {
        assert_eq!(ACTIVE, "target");
        assert_eq!(active(), &TARGET);
        assert_eq!(app_name_for_channel("stable"), "Lukuma Text Editor");
        assert_eq!(app_name_for_channel("beta"), "Lukuma Text Editor Beta");
        assert_eq!(data_dir_name_for_channel("stable"), "Lukuma Text Editor");
        assert_eq!(data_dir_name_for_channel("beta"), "Lukuma Text Editor Beta");
        assert_eq!(keychain_service_for_channel("stable"), "io.lukuma.text");
        assert_eq!(keychain_service_for_channel("beta"), "io.lukuma.text.beta");
    }

    #[test]
    fn target_identity_is_lukuma() {
        assert_eq!(TARGET.brand, "Lukuma");
        assert_eq!(TARGET.product, "Lukuma Text Editor");
        assert_eq!(TARGET.beta_product, "Lukuma Text Editor Beta");
        assert_eq!(TARGET.bundle_id, "io.lukuma.text");
        assert_eq!(TARGET.beta_bundle_id, "io.lukuma.text.beta");
        assert_eq!(TARGET.data_dir, "Lukuma Text Editor");
        assert_eq!(TARGET.keychain, "io.lukuma.text");
        assert_eq!(TARGET.updater_keychain, "lukuma.updater");
        assert_eq!(TARGET.cli, "bradbit");
        assert_eq!(TARGET.kit_manifest, "lukuma-kit.json");
    }

    #[test]
    fn bundle_ids_resolve_for_both_identities() {
        assert_eq!(
            channel_from_bundle_id("com.bradbit.editor"),
            Some((&LEGACY, "stable"))
        );
        assert_eq!(
            channel_from_bundle_id("com.bradbit.editor.beta"),
            Some((&LEGACY, "beta"))
        );
        assert_eq!(
            channel_from_bundle_id("io.lukuma.text"),
            Some((&TARGET, "stable"))
        );
        assert_eq!(
            channel_from_bundle_id("io.lukuma.text.beta"),
            Some((&TARGET, "beta"))
        );
        assert_eq!(channel_from_bundle_id("com.example.other"), None);
    }

    #[test]
    fn updater_base_url_uses_the_active_default() {
        // CI does not set the override env vars for these tests.
        assert_eq!(updater_base_url(), TARGET.updater_base_url);
    }
}
