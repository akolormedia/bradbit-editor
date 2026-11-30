//! Activation state for skills, stored in app data.
//!
//! Every skill is active by default. The global map holds the default for each
//! skill and the project map overrides it for the current folder. The runtime
//! receives the effective disabled IDs as `permission.skill` rules in
//! `OPENCODE_CONFIG_CONTENT`.

use crate::skills::{self, SkillInfo};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const STATE_FILE: &str = "skill-activation.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillActivationFile {
    #[serde(default)]
    pub global: BTreeMap<String, bool>,
    #[serde(default)]
    pub projects: BTreeMap<String, BTreeMap<String, bool>>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillActivationState {
    pub global: BTreeMap<String, bool>,
    pub project: BTreeMap<String, bool>,
    pub effective: BTreeMap<String, bool>,
    pub has_project: bool,
}

/// Stable app-data key for a skill. The frontend builds the same value.
pub fn skill_key(skill: &SkillInfo) -> String {
    format!("{}:{}:{}", skill.scope, skill.source, skill.id)
}

pub fn state(project_root: Option<&str>) -> Result<SkillActivationState, String> {
    let file = load_file()?;
    state_from(&file, project_root)
}

pub fn set(
    project_root: Option<&str>,
    key: &str,
    target: &str,
    active: bool,
) -> Result<SkillActivationState, String> {
    if key.trim().is_empty() {
        return Err("The skill key cannot be empty".to_string());
    }
    let mut file = load_file()?;
    match target {
        "global" => {
            file.global.insert(key.to_string(), active);
        }
        "project" => {
            let project = project_key(project_root)?
                .ok_or_else(|| "Open a folder before changing a project skill".to_string())?;
            file.projects
                .entry(project)
                .or_default()
                .insert(key.to_string(), active);
        }
        other => return Err(format!("Unknown activation target '{other}'")),
    }
    save_file(&file)?;
    state(project_root)
}

pub fn clear_project(
    project_root: Option<&str>,
    key: &str,
) -> Result<SkillActivationState, String> {
    if key.trim().is_empty() {
        return Err("The skill key cannot be empty".to_string());
    }
    let Some(project) = project_key(project_root)? else {
        return Err("Open a folder before changing a project skill".to_string());
    };
    let mut file = load_file()?;
    if let Some(project_state) = file.projects.get_mut(&project) {
        project_state.remove(key);
        if project_state.is_empty() {
            file.projects.remove(&project);
        }
    }
    save_file(&file)?;
    state(project_root)
}

/// Effective allow/deny rule for every skill the runtime can load. Only
/// skills that are effective in the catalog are included; an overridden skill
/// cannot change the runtime behaviour of its ID.
pub fn effective_rules(project_root: Option<&str>) -> Result<BTreeMap<String, bool>, String> {
    let state = state(project_root)?;
    let catalog = skills::discover(project_root)?;
    Ok(effective_rules_for(&state, &catalog))
}

/// Returns the first explicitly attached skill that the current activation
/// state denies. The editor blocks this before sending; the backend repeats the
/// check so an explicit mention can never bypass a disabled skill.
pub fn disabled_skill(
    project_root: Option<&str>,
    ids: &[String],
) -> Result<Option<String>, String> {
    let rules = effective_rules(project_root)?;
    Ok(disabled_skill_in(&rules, ids))
}

fn disabled_skill_in(rules: &BTreeMap<String, bool>, ids: &[String]) -> Option<String> {
    ids.iter()
        .find(|id| rules.get(*id) == Some(&false))
        .cloned()
}

fn effective_rules_for(
    state: &SkillActivationState,
    catalog: &skills::SkillCatalog,
) -> BTreeMap<String, bool> {
    let mut rules = BTreeMap::new();
    for skill in catalog.skills.iter().filter(|skill| skill.effective) {
        let key = skill_key(skill);
        let active = state.effective.get(&key).copied().unwrap_or(true);
        rules
            .entry(skill.id.clone())
            .and_modify(|value| *value = *value && active)
            .or_insert(active);
    }
    rules
}

/// Merges explicit skill allow/deny rules into an existing inline config.
pub fn merge_permissions(
    existing: Option<&str>,
    rules: &BTreeMap<String, bool>,
) -> Result<Option<String>, String> {
    if rules.is_empty() {
        return Ok(existing.map(str::to_string));
    }
    let mut root = match existing.map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => serde_json::from_str::<Value>(raw)
            .map_err(|error| format!("OPENCODE_CONFIG_CONTENT is not valid JSON: {error}"))?,
        None => json!({}),
    };
    let object = root
        .as_object_mut()
        .ok_or_else(|| "OPENCODE_CONFIG_CONTENT must be a JSON object".to_string())?;

    let permission = object.entry("permission").or_insert_with(|| json!({}));
    if let Value::String(value) = permission {
        *permission = json!({ "*": value.clone() });
    }
    let permission = permission
        .as_object_mut()
        .ok_or_else(|| "OPENCODE_CONFIG_CONTENT permission must be an object".to_string())?;

    let mut skill = serde_json::Map::new();
    for (id, active) in rules {
        skill.insert(
            id.clone(),
            Value::String(if *active { "allow" } else { "deny" }.to_string()),
        );
    }
    permission.insert("skill".to_string(), Value::Object(skill));

    serde_json::to_string(&root)
        .map(Some)
        .map_err(|error| format!("Could not serialize the skill permissions: {error}"))
}

fn state_from(
    file: &SkillActivationFile,
    project_root: Option<&str>,
) -> Result<SkillActivationState, String> {
    let project = project_key(project_root)?;
    let project_state = project
        .as_ref()
        .and_then(|root| file.projects.get(root))
        .cloned()
        .unwrap_or_default();
    let mut effective = BTreeMap::new();
    for key in file.global.keys().chain(project_state.keys()) {
        let active = project_state
            .get(key)
            .or_else(|| file.global.get(key))
            .copied()
            .unwrap_or(true);
        effective.insert(key.clone(), active);
    }
    Ok(SkillActivationState {
        global: file.global.clone(),
        project: project_state,
        effective,
        has_project: project.is_some(),
    })
}

fn project_key(project_root: Option<&str>) -> Result<Option<String>, String> {
    let Some(root) = project_root else {
        return Ok(None);
    };
    let path = fs::canonicalize(root).unwrap_or_else(|_| PathBuf::from(root));
    Ok(Some(path.to_string_lossy().to_string()))
}

fn state_path() -> Result<PathBuf, String> {
    Ok(crate::settings::config_dir()?.join(STATE_FILE))
}

fn load_file() -> Result<SkillActivationFile, String> {
    load_from(&state_path()?)
}

fn load_from(path: &Path) -> Result<SkillActivationFile, String> {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw)
            .map_err(|error| format!("Could not read the skill activation state: {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(SkillActivationFile::default())
        }
        Err(error) => Err(format!(
            "Could not read the skill activation state: {error}"
        )),
    }
}

fn save_file(file: &SkillActivationFile) -> Result<(), String> {
    let path = state_path()?;
    save_to(&path, file)
}

fn save_to(path: &Path, file: &SkillActivationFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create the settings folder: {error}"))?;
    }
    let raw = serde_json::to_string_pretty(file)
        .map_err(|error| format!("Could not serialize the skill activation state: {error}"))?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, raw)
        .map_err(|error| format!("Could not write the skill activation state: {error}"))?;
    fs::rename(&temp, path)
        .map_err(|error| format!("Could not save the skill activation state: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use tempfile::tempdir;

    fn skill(scope: &str, source: &str, id: &str, effective: bool) -> SkillInfo {
        SkillInfo {
            id: id.to_string(),
            name: id.to_string(),
            description: "Description".to_string(),
            aliases: Vec::new(),
            i18n: BTreeMap::new(),
            source: source.to_string(),
            scope: scope.to_string(),
            path: format!("/skills/{id}/SKILL.md"),
            root: "/skills".to_string(),
            relative_path: format!("{id}/SKILL.md"),
            format: "directory".to_string(),
            valid: true,
            errors: Vec::new(),
            warnings: Vec::new(),
            autoinvoke: true,
            disable_model_invocation: false,
            files: Vec::new(),
            effective,
            overridden_by: None,
        }
    }

    #[test]
    fn builds_stable_keys_and_defaults_to_active() {
        let info = skill("project", "kit", "review", true);
        assert_eq!(skill_key(&info), "project:kit:review");
        let file = SkillActivationFile::default();
        let state = state_from(&file, None).unwrap();
        assert!(state
            .effective
            .get("project:kit:review")
            .copied()
            .unwrap_or(true));
        assert!(!state.has_project);
    }

    #[test]
    fn project_overrides_take_precedence_over_global() {
        let mut file = SkillActivationFile::default();
        file.global.insert("global:app:review".to_string(), true);
        file.global.insert("global:app:voice".to_string(), true);
        file.projects.insert(
            "/project".to_string(),
            BTreeMap::from([
                ("global:app:review".to_string(), false),
                ("global:app:voice".to_string(), true),
            ]),
        );
        let state = state_from(&file, Some("/project")).unwrap();
        assert!(state.global["global:app:review"]);
        assert!(!state.project["global:app:review"]);
        assert!(!state.effective["global:app:review"]);
        assert!(state.effective["global:app:voice"]);
        assert!(state.has_project);

        let without_project = state_from(&file, None).unwrap();
        assert!(without_project.effective["global:app:review"]);
        assert!(without_project.project.is_empty());
    }

    #[test]
    fn saves_and_loads_the_state_atomically() {
        let dir = tempdir().unwrap();
        let path = dir.path().join(STATE_FILE);
        let mut file = SkillActivationFile::default();
        file.global.insert("global:app:review".to_string(), false);
        file.projects.insert(
            "/project".to_string(),
            BTreeMap::from([("global:app:voice".to_string(), false)]),
        );
        save_to(&path, &file).unwrap();
        assert_eq!(load_from(&path).unwrap(), file);
        assert!(!dir.path().join("skill-activation.json.tmp").exists());
    }

    #[test]
    fn builds_explicit_rules_only_for_effective_skills() {
        let mut file = SkillActivationFile::default();
        file.global.insert("global:app:review".to_string(), false);
        file.global
            .insert("global:opencode:review".to_string(), false);
        file.global.insert("project:kit:voice".to_string(), false);
        let state = state_from(&file, None).unwrap();
        let catalog = skills::SkillCatalog {
            skills: vec![
                skill("global", "app", "review", true),
                skill("global", "opencode", "review", false),
                skill("project", "kit", "voice", true),
                skill("project", "kit", "active", true),
            ],
            warnings: Vec::new(),
        };
        let rules = effective_rules_for(&state, &catalog);
        assert_eq!(rules.get("review"), Some(&false));
        assert_eq!(rules.get("voice"), Some(&false));
        assert_eq!(rules.get("active"), Some(&true));
        assert_eq!(rules.len(), 3);
    }

    #[test]
    fn detects_disabled_explicit_skill_mentions() {
        let rules = BTreeMap::from([("review".to_string(), false), ("voice".to_string(), true)]);
        let ids = vec!["voice".to_string(), "review".to_string()];
        assert_eq!(disabled_skill_in(&rules, &ids), Some("review".to_string()));
        assert_eq!(disabled_skill_in(&rules, &["voice".to_string()]), None);
        assert_eq!(disabled_skill_in(&rules, &["missing".to_string()]), None);
    }

    #[test]
    fn project_disables_only_affect_the_matching_project() {
        let mut file = SkillActivationFile::default();
        file.global.insert("global:app:review".to_string(), true);
        file.projects.insert(
            "/project-a".to_string(),
            BTreeMap::from([("global:app:review".to_string(), false)]),
        );
        let catalog = skills::SkillCatalog {
            skills: vec![skill("global", "app", "review", true)],
            warnings: Vec::new(),
        };
        let project_a = state_from(&file, Some("/project-a")).unwrap();
        let project_b = state_from(&file, Some("/project-b")).unwrap();
        assert_eq!(
            effective_rules_for(&project_a, &catalog).get("review"),
            Some(&false)
        );
        assert_eq!(
            effective_rules_for(&project_b, &catalog).get("review"),
            Some(&true)
        );
    }

    #[test]
    fn merges_allow_and_deny_rules_into_the_config() {
        let rules = BTreeMap::from([("review".to_string(), false), ("voice".to_string(), true)]);
        let content = merge_permissions(
            Some(r#"{"instructions":["/tmp/policy.md"],"permission":{"edit":"deny"}}"#),
            &rules,
        )
        .unwrap()
        .unwrap();
        let value: Value = serde_json::from_str(&content).unwrap();
        assert_eq!(value["instructions"][0], "/tmp/policy.md");
        assert_eq!(value["permission"]["edit"], "deny");
        assert_eq!(value["permission"]["skill"]["review"], "deny");
        assert_eq!(value["permission"]["skill"]["voice"], "allow");
        assert!(value["permission"]["skill"]["*"].is_null());
    }

    #[test]
    fn preserves_a_global_permission_string() {
        let rules = BTreeMap::from([("review".to_string(), false)]);
        let content = merge_permissions(Some(r#"{"permission":"ask"}"#), &rules)
            .unwrap()
            .unwrap();
        let value: Value = serde_json::from_str(&content).unwrap();
        assert_eq!(value["permission"]["*"], "ask");
        assert_eq!(value["permission"]["skill"]["review"], "deny");
    }

    #[test]
    fn skips_merging_when_nothing_is_disabled() {
        let rules = BTreeMap::new();
        assert_eq!(merge_permissions(None, &rules).unwrap(), None);
        assert_eq!(
            merge_permissions(Some(r#"{"instructions":[]}"#), &rules).unwrap(),
            Some(r#"{"instructions":[]}"#.to_string())
        );
    }
}
