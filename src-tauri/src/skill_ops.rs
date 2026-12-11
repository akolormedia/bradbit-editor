//! Create, edit, duplicate and delete app-managed skills.
//!
//! Only two folders are writable: the global Lukuma library
//! (`config_dir()/skills`) and the current project's `.lukuma/skills` or
//! legacy `.bradbit/skills`.
//! Compatibility sources (`~/.claude/skills`, `.opencode/skills`, ...) are
//! inspected and duplicated, never edited in place.

use crate::skill_audit::{self, SkillAuditEvent};
use crate::skills::{self, SkillInfo, SkillLocalized};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_ID_CHARS: usize = 64;
const MAX_NAME_CHARS: usize = 80;
const MAX_DESCRIPTION_CHARS: usize = 2_000;
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const MAX_ALIASES: usize = 20;
const MAX_EDIT_FILE_BYTES: u64 = 512 * 1024;
const MAX_DRAFT_FILE_BYTES: usize = 512 * 1024;
const MAX_DRAFT_TOTAL_BYTES: usize = 10 * 1024 * 1024;
const MAX_DRAFT_FILES: usize = 100;
const MAX_COPY_FILES: usize = 500;
const MAX_COPY_BYTES: u64 = 50 * 1024 * 1024;
const MAX_COPY_DEPTH: usize = 6;
const MAX_SUPPORT_PATH_CHARS: usize = 512;
const MAX_SUPPORT_DEPTH: usize = 6;
const MAX_I18N_LANGUAGES: usize = 10;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileEdit {
    pub path: String,
    pub editable: bool,
    pub content: Option<String>,
    pub size: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillEditData {
    pub info: SkillInfo,
    pub body: String,
    pub files: Vec<SkillFileEdit>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileDraft {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDraft {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default = "default_true")]
    pub autoinvoke: bool,
    #[serde(default)]
    pub disable_model_invocation: bool,
    #[serde(default)]
    pub i18n: BTreeMap<String, SkillLocalized>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub files: Vec<SkillFileDraft>,
    #[serde(default)]
    pub removed_files: Vec<String>,
}

fn default_true() -> bool {
    true
}

pub fn load(project_root: Option<&str>, scope: &str, id: &str) -> Result<SkillEditData, String> {
    let root = owned_root(project_root, scope)?;
    let catalog = skills::discover(project_root)?;
    let info = catalog
        .skills
        .into_iter()
        .find(|skill| skill.id == id && Path::new(&skill.root) == root)
        .ok_or_else(|| {
            format!("The skill '{id}' does not exist in the app-managed {scope} folder")
        })?;
    let document = skills::read(project_root, &info.path)?;
    let files = collect_edit_files(&document.info);
    Ok(SkillEditData {
        info: document.info,
        body: document.body,
        files,
    })
}

/// Reads any known skill (including compatibility sources) for duplication.
pub fn inspect(project_root: Option<&str>, path: &str) -> Result<SkillEditData, String> {
    let document = skills::read(project_root, path)?;
    let files = collect_edit_files(&document.info);
    Ok(SkillEditData {
        info: document.info,
        body: document.body,
        files,
    })
}

pub fn save(
    project_root: Option<&str>,
    scope: &str,
    original_id: Option<&str>,
    copy_from_path: Option<&str>,
    draft: &SkillDraft,
) -> Result<SkillInfo, String> {
    let root = owned_root(project_root, scope)?;
    let draft = normalize_draft(draft)?;

    let editing_same_id = original_id == Some(draft.id.as_str());
    if !editing_same_id {
        let catalog = skills::discover(project_root)?;
        if let Some(conflict) = catalog
            .skills
            .iter()
            .find(|skill| skill.id == draft.id && skill.scope == scope)
        {
            return Err(format!(
                "A skill with the ID '{}' already exists in the {} scope ({})",
                draft.id, scope, conflict.path
            ));
        }
    }

    let copy_source = match copy_from_path {
        Some(path) => {
            let document = skills::read(project_root, path)?;
            Some((
                PathBuf::from(&document.info.path),
                document.info.format == "directory",
            ))
        }
        None => None,
    };

    let saved_path = save_in_root(
        &root,
        original_id,
        copy_source.as_ref().map(|(path, _)| path.as_path()),
        copy_source
            .as_ref()
            .map(|(_, is_dir)| *is_dir)
            .unwrap_or(false),
        &draft,
    )?;

    let catalog = skills::discover(project_root)?;
    let canonical = fs::canonicalize(&saved_path).unwrap_or(saved_path);
    let saved = catalog
        .skills
        .into_iter()
        .find(|skill| {
            fs::canonicalize(&skill.path)
                .map(|path| path == canonical)
                .unwrap_or(false)
        })
        .ok_or_else(|| {
            "The skill was saved but could not be read back. Check the folder permissions"
                .to_string()
        })?;
    let _ = skill_audit::record(SkillAuditEvent::success(
        if original_id.is_some() {
            "update"
        } else {
            "install"
        },
        scope,
        &saved.id,
        Some("editor".to_string()),
        saved.files.len() + 1,
        0,
    ));
    Ok(saved)
}

pub fn delete(
    project_root: Option<&str>,
    scope: &str,
    id: &str,
    use_trash: bool,
) -> Result<(), String> {
    let root = owned_root(project_root, scope)?;
    let skill_file = find_skill_path(&root, id)?;
    let target = deletable_path(&root, id, &skill_file)?;
    if is_symlink(&target) {
        return Err("Symbolic links cannot be deleted from the skills manager".to_string());
    }
    let files = count_files(&target);
    let result = if use_trash {
        move_to_trash(&target)
    } else {
        remove_path(&target)
    };
    if result.is_ok() {
        let _ = skill_audit::record(SkillAuditEvent::success(
            "uninstall",
            scope,
            id,
            None,
            files,
            0,
        ));
    }
    result
}

fn count_files(path: &Path) -> usize {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return 0;
    };
    if metadata.is_file() {
        return 1;
    }
    if !metadata.is_dir() {
        return 0;
    }
    fs::read_dir(path)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| count_files(&entry.path()))
                .sum()
        })
        .unwrap_or(0)
}

pub(crate) fn owned_root(project_root: Option<&str>, scope: &str) -> Result<PathBuf, String> {
    let root = match scope {
        "global" => crate::settings::config_dir()?.join("skills"),
        "project" => {
            let project = project_root
                .ok_or_else(|| "Open a folder before managing project skills".to_string())?;
            let project = Path::new(project);
            if project.join(".lukuma/skills").is_dir() {
                project.join(".lukuma/skills")
            } else if project.join(".bradbit/skills").is_dir() {
                project.join(".bradbit/skills")
            } else {
                project.join(".lukuma/skills")
            }
        }
        other => return Err(format!("Unknown skill scope '{other}'")),
    };
    fs::create_dir_all(&root)
        .map_err(|error| format!("Could not create the skills folder: {error}"))?;
    fs::canonicalize(&root).map_err(|error| format!("Could not open the skills folder: {error}"))
}

fn normalize_draft(draft: &SkillDraft) -> Result<SkillDraft, String> {
    let id = draft.id.trim().to_string();
    if !skills::valid_skill_id(&id) {
        return Err(
            "Skill IDs must use lowercase kebab-case, start with a letter or number and be at most 64 characters"
                .to_string(),
        );
    }
    if id.chars().count() > MAX_ID_CHARS {
        return Err("The skill ID is too long".to_string());
    }

    let name = collapse_whitespace(&draft.name);
    if name.is_empty() {
        return Err("The skill name cannot be empty".to_string());
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(format!(
            "The skill name cannot exceed {MAX_NAME_CHARS} characters"
        ));
    }

    let description = draft.description.trim().to_string();
    if description.is_empty() {
        return Err(
            "The description is required: the agent uses it to decide when to load the skill"
                .to_string(),
        );
    }
    if description.chars().count() > MAX_DESCRIPTION_CHARS {
        return Err(format!(
            "The description cannot exceed {MAX_DESCRIPTION_CHARS} characters"
        ));
    }

    let aliases = normalize_aliases(&draft.aliases)?;
    let body = normalize_body(&draft.body);
    if body.len() > MAX_BODY_BYTES {
        return Err("The skill body exceeds the 2 MB limit".to_string());
    }

    let i18n = normalize_i18n(&draft.i18n)?;

    let mut seen_files = HashSet::new();
    let mut files = Vec::with_capacity(draft.files.len());
    if draft.files.len() > MAX_DRAFT_FILES {
        return Err(format!(
            "A skill can have at most {MAX_DRAFT_FILES} edited support files"
        ));
    }
    let mut total_bytes = 0usize;
    for file in &draft.files {
        let path = normalize_support_path(&file.path)?;
        if !seen_files.insert(path.clone()) {
            return Err(format!("The support file '{}' is repeated", file.path));
        }
        if file.content.len() > MAX_DRAFT_FILE_BYTES {
            return Err(format!(
                "The support file '{}' exceeds the 512 KB editing limit",
                file.path
            ));
        }
        total_bytes += file.content.len();
        if total_bytes > MAX_DRAFT_TOTAL_BYTES {
            return Err("The support files exceed the 10 MB limit".to_string());
        }
        files.push(SkillFileDraft {
            path,
            content: normalize_body(&file.content),
        });
    }

    let mut removed = Vec::with_capacity(draft.removed_files.len());
    let mut seen_removed = HashSet::new();
    for path in &draft.removed_files {
        let path = normalize_support_path(path)?;
        if seen_files.contains(&path) {
            return Err(format!(
                "The support file '{}' cannot be edited and removed at the same time",
                path
            ));
        }
        if seen_removed.insert(path.clone()) {
            removed.push(path);
        }
    }

    Ok(SkillDraft {
        id,
        name,
        description,
        aliases,
        autoinvoke: draft.autoinvoke && !draft.disable_model_invocation,
        disable_model_invocation: draft.disable_model_invocation,
        i18n,
        body,
        files,
        removed_files: removed,
    })
}

fn collapse_whitespace(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_aliases(value: &[String]) -> Result<Vec<String>, String> {
    let mut aliases = Vec::new();
    let mut seen = HashSet::new();
    for alias in value {
        let alias = collapse_whitespace(alias);
        if alias.is_empty() {
            continue;
        }
        if alias.chars().count() > MAX_ID_CHARS {
            return Err("An alias is too long".to_string());
        }
        let key = alias.to_lowercase();
        if seen.insert(key) {
            aliases.push(alias);
        }
    }
    if aliases.len() > MAX_ALIASES {
        return Err(format!("A skill can have at most {MAX_ALIASES} aliases"));
    }
    Ok(aliases)
}

fn normalize_body(body: &str) -> String {
    let body = body.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = body.trim_end_matches('\n');
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("{trimmed}\n")
    }
}

fn normalize_i18n(
    values: &BTreeMap<String, SkillLocalized>,
) -> Result<BTreeMap<String, SkillLocalized>, String> {
    if values.len() > MAX_I18N_LANGUAGES {
        return Err(format!(
            "A skill can have at most {MAX_I18N_LANGUAGES} localized versions"
        ));
    }
    let mut result = BTreeMap::new();
    for (language, value) in values {
        let language = language.trim().to_lowercase();
        if !valid_language_code(&language) {
            return Err(format!("'{language}' is not a valid language code"));
        }
        let name = value
            .name
            .as_deref()
            .map(collapse_whitespace)
            .filter(|value| !value.is_empty());
        let description = value
            .description
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        if let Some(name) = &name {
            if name.chars().count() > MAX_NAME_CHARS {
                return Err("A localized name is too long".to_string());
            }
        }
        if let Some(description) = &description {
            if description.chars().count() > MAX_DESCRIPTION_CHARS {
                return Err("A localized description is too long".to_string());
            }
        }
        let aliases = normalize_aliases(&value.aliases)?;
        result.insert(
            language,
            SkillLocalized {
                name,
                description,
                aliases,
            },
        );
    }
    Ok(result)
}

fn valid_language_code(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 8
        && value.chars().all(|character| {
            character.is_ascii_lowercase() || character.is_ascii_digit() || character == '-'
        })
}

fn normalize_support_path(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("The support file path cannot be empty".to_string());
    }
    if trimmed.contains('\\') {
        return Err(format!(
            "The support file path '{}' must use forward slashes",
            raw
        ));
    }
    if trimmed.len() > MAX_SUPPORT_PATH_CHARS {
        return Err("The support file path is too long".to_string());
    }
    let path = Path::new(trimmed);
    if path.is_absolute() {
        return Err("Support file paths cannot be absolute".to_string());
    }
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::CurDir => continue,
            Component::Normal(value) => {
                let value = value.to_string_lossy().to_string();
                if value.is_empty() {
                    continue;
                }
                if value.starts_with('.') {
                    return Err(format!(
                        "Hidden support files are not supported: '{}'",
                        value
                    ));
                }
                if value.eq_ignore_ascii_case("node_modules") {
                    return Err("node_modules cannot be used as a support folder".to_string());
                }
                if value.to_lowercase().starts_with(".bradbit-skill-") {
                    return Err("Reserved support file name".to_string());
                }
                parts.push(value);
            }
            _ => {
                return Err(format!(
                    "The support file path '{}' cannot contain '..' or prefixes",
                    raw
                ));
            }
        }
    }
    if parts.is_empty() {
        return Err("The support file path cannot be empty".to_string());
    }
    if parts.len() > MAX_SUPPORT_DEPTH {
        return Err(format!(
            "Support files can be nested at most {MAX_SUPPORT_DEPTH} levels"
        ));
    }
    let joined = parts.join("/");
    if parts
        .iter()
        .any(|part| part.eq_ignore_ascii_case("SKILL.md"))
    {
        return Err("SKILL.md is reserved for the skill instructions".to_string());
    }
    Ok(joined)
}

fn render_skill_file(
    draft: &SkillDraft,
    mut mapping: serde_yaml::Mapping,
) -> Result<String, String> {
    set_string(&mut mapping, "name", &draft.name);
    set_string(&mut mapping, "description", &draft.description);
    if draft.aliases.is_empty() {
        remove_key(&mut mapping, "aliases");
    } else {
        mapping.insert(
            yaml_key("aliases"),
            serde_yaml::Value::Sequence(
                draft
                    .aliases
                    .iter()
                    .map(|alias| serde_yaml::Value::String(alias.clone()))
                    .collect(),
            ),
        );
    }

    // The app writes auto-invocation inside metadata; drop the legacy
    // top-level key so the file has a single source of truth.
    remove_key(&mut mapping, "autoinvoke");
    let mut metadata = match remove_key(&mut mapping, "metadata") {
        Some(serde_yaml::Value::Mapping(value)) => value,
        _ => serde_yaml::Mapping::new(),
    };
    metadata.insert(
        yaml_key("opencode/autoinvoke"),
        serde_yaml::Value::Bool(draft.autoinvoke),
    );
    mapping.insert(yaml_key("metadata"), serde_yaml::Value::Mapping(metadata));

    if draft.disable_model_invocation {
        mapping.insert(
            yaml_key("disable-model-invocation"),
            serde_yaml::Value::Bool(true),
        );
    } else {
        remove_key(&mut mapping, "disable-model-invocation");
    }

    let mut existing_i18n = match remove_key(&mut mapping, "i18n") {
        Some(serde_yaml::Value::Mapping(value)) => value,
        _ => serde_yaml::Mapping::new(),
    };
    let mut i18n = serde_yaml::Mapping::new();
    for (language, value) in &draft.i18n {
        let mut entry = match existing_i18n.remove(yaml_key(language)) {
            Some(serde_yaml::Value::Mapping(value)) => value,
            _ => serde_yaml::Mapping::new(),
        };
        set_optional_string(&mut entry, "name", value.name.as_deref());
        set_optional_string(&mut entry, "description", value.description.as_deref());
        if value.aliases.is_empty() {
            remove_key(&mut entry, "aliases");
        } else {
            entry.insert(
                yaml_key("aliases"),
                serde_yaml::Value::Sequence(
                    value
                        .aliases
                        .iter()
                        .map(|alias| serde_yaml::Value::String(alias.clone()))
                        .collect(),
                ),
            );
        }
        if !entry.is_empty() {
            i18n.insert(yaml_key(language), serde_yaml::Value::Mapping(entry));
        }
    }
    if i18n.is_empty() {
        remove_key(&mut mapping, "i18n");
    } else {
        mapping.insert(yaml_key("i18n"), serde_yaml::Value::Mapping(i18n));
    }

    let yaml = serde_yaml::to_string(&mapping)
        .map_err(|error| format!("Could not render the skill frontmatter: {error}"))?;
    let yaml = yaml.trim_end();
    let body = draft.body.trim_start_matches('\n');
    let mut file = String::with_capacity(yaml.len() + body.len() + 12);
    file.push_str("---\n");
    file.push_str(yaml);
    file.push_str("\n---\n\n");
    file.push_str(body);
    if !file.ends_with('\n') {
        file.push('\n');
    }
    Ok(file)
}

fn yaml_key(value: &str) -> serde_yaml::Value {
    serde_yaml::Value::String(value.to_string())
}

fn set_string(mapping: &mut serde_yaml::Mapping, key: &str, value: &str) {
    mapping.insert(yaml_key(key), serde_yaml::Value::String(value.to_string()));
}

fn set_optional_string(mapping: &mut serde_yaml::Mapping, key: &str, value: Option<&str>) {
    match value {
        Some(value) => set_string(mapping, key, value),
        None => {
            remove_key(mapping, key);
        }
    }
}

fn remove_key(mapping: &mut serde_yaml::Mapping, key: &str) -> Option<serde_yaml::Value> {
    mapping.remove(yaml_key(key))
}

fn read_frontmatter_mapping(path: &Path) -> Option<serde_yaml::Mapping> {
    let raw = fs::read_to_string(path).ok()?;
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
    let mut lines = raw.split_inclusive('\n');
    let first = lines.next()?;
    if first.trim_end() != "---" {
        return None;
    }
    let mut frontmatter = String::new();
    let mut closed = false;
    for line in lines {
        if line.trim_end() == "---" || line.trim_end() == "..." {
            closed = true;
            break;
        }
        frontmatter.push_str(line);
    }
    if !closed {
        return None;
    }
    match serde_yaml::from_str::<serde_yaml::Value>(&frontmatter).ok()? {
        serde_yaml::Value::Mapping(mapping) => Some(mapping),
        _ => None,
    }
}

fn save_in_root(
    root: &Path,
    original_id: Option<&str>,
    copy_from_path: Option<&Path>,
    copy_from_directory: bool,
    draft: &SkillDraft,
) -> Result<PathBuf, String> {
    let current = match original_id {
        Some(id) => Some(find_skill_path(root, id)?),
        None => None,
    };
    let same_id = original_id == Some(draft.id.as_str());
    let target_dir = root.join(&draft.id);
    let target_file = root.join(format!("{}.md", draft.id));
    if !same_id && (target_dir.exists() || target_file.exists()) {
        return Err(format!(
            "A skill with the ID '{}' already exists in this folder",
            draft.id
        ));
    }

    let base_frontmatter = current
        .as_deref()
        .or(copy_from_path)
        .and_then(read_frontmatter_mapping)
        .unwrap_or_default();
    let rendered = render_skill_file(draft, base_frontmatter)?;
    let current_is_flat = current.as_ref().map(|path| path.is_file()).unwrap_or(false);
    let keep_flat = current_is_flat && draft.files.is_empty() && draft.removed_files.is_empty();

    if keep_flat {
        let target = if same_id {
            current.as_ref().cloned().unwrap_or(target_file)
        } else {
            target_file
        };
        write_atomic(&target, rendered.as_bytes())?;
        if !same_id {
            if let Some(current) = &current {
                remove_path(current)?;
            }
        }
        return Ok(target);
    }

    let temp = unique_sibling(root, ".bradbit-skill-tmp")?;
    fs::create_dir_all(&temp)
        .map_err(|error| format!("Could not create the temporary skill folder: {error}"))?;

    let copy_source = if copy_from_directory {
        copy_from_path.and_then(|path| {
            if path
                .file_name()
                .map(|name| name == "SKILL.md")
                .unwrap_or(false)
            {
                path.parent().map(Path::to_path_buf)
            } else {
                None
            }
        })
    } else {
        current.as_ref().and_then(|path| {
            if path
                .file_name()
                .map(|name| name == "SKILL.md")
                .unwrap_or(false)
            {
                path.parent().map(Path::to_path_buf)
            } else {
                None
            }
        })
    };

    let result = (|| -> Result<(), String> {
        if let Some(source) = &copy_source {
            let mut copied_files = 0usize;
            let mut copied_bytes = 0u64;
            copy_directory(
                source,
                &temp,
                0,
                &mut copied_files,
                &mut copied_bytes,
                copy_from_path.is_some(),
            )?;
        }
        write_atomic(&temp.join("SKILL.md"), rendered.as_bytes())?;
        for file in &draft.files {
            let relative = normalize_support_path(&file.path)?;
            let target = temp.join(&relative);
            if fs::symlink_metadata(&target)
                .map(|metadata| metadata.is_dir())
                .unwrap_or(false)
            {
                return Err(format!(
                    "The support file '{}' collides with an existing folder",
                    file.path
                ));
            }
            write_atomic(&target, file.content.as_bytes())?;
        }
        for path in &draft.removed_files {
            let relative = normalize_support_path(path)?;
            let target = temp.join(&relative);
            if target.exists() {
                remove_path(&target)?;
            }
        }
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_dir_all(&temp);
        return Err(error);
    }

    let old_path = if same_id {
        if target_dir.is_dir() {
            Some(target_dir.as_path())
        } else {
            current.as_deref()
        }
    } else {
        current.as_deref().and_then(|path| {
            if path
                .file_name()
                .map(|name| name == "SKILL.md")
                .unwrap_or(false)
            {
                path.parent()
            } else {
                Some(path)
            }
        })
    };
    if let Err(error) = commit_directory(&temp, &target_dir, old_path) {
        let _ = fs::remove_dir_all(&temp);
        return Err(error);
    }
    Ok(target_dir.join("SKILL.md"))
}

pub(crate) fn commit_directory(
    temp: &Path,
    target: &Path,
    old_path: Option<&Path>,
) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "The skill destination has no parent folder".to_string())?;
    let backup = match old_path {
        Some(path) if path.exists() => {
            let backup = unique_sibling(parent, ".bradbit-skill-backup")?;
            fs::rename(path, &backup)
                .map_err(|error| format!("Could not prepare the skill update: {error}"))?;
            Some(backup)
        }
        _ => None,
    };

    match fs::rename(temp, target) {
        Ok(()) => {
            if let Some(backup) = backup {
                let _ = remove_path(&backup);
            }
            Ok(())
        }
        Err(error) => {
            if let Some(backup) = backup {
                if let Some(old_path) = old_path {
                    let _ = fs::rename(&backup, old_path);
                }
            }
            Err(format!("Could not save the skill folder: {error}"))
        }
    }
}

pub(crate) fn find_skill_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !skills::valid_skill_id(id) {
        return Err(format!("'{id}' is not a valid skill ID"));
    }
    let directory = root.join(id);
    let directory_file = directory.join("SKILL.md");
    let has_directory =
        directory_file.is_file() && !is_symlink(&directory) && !is_symlink(&directory_file);
    let flat_file = root.join(format!("{id}.md"));
    let has_flat = flat_file.is_file() && !is_symlink(&flat_file);
    if has_directory && has_flat {
        return Err(format!(
            "The skill '{id}' exists both as a folder and as a file. Resolve the duplicate before editing it"
        ));
    }
    if has_directory {
        return Ok(directory_file);
    }
    if has_flat {
        return Ok(flat_file);
    }
    Err(format!(
        "The skill '{id}' does not exist in the app-managed folder"
    ))
}

fn deletable_path(root: &Path, id: &str, skill_file: &Path) -> Result<PathBuf, String> {
    if skill_file
        .file_name()
        .map(|name| name == "SKILL.md")
        .unwrap_or(false)
    {
        let directory = skill_file
            .parent()
            .ok_or_else(|| "The skill folder is not valid".to_string())?;
        if directory.parent() != Some(root) {
            return Err("The skill folder is outside the managed skills root".to_string());
        }
        Ok(directory.to_path_buf())
    } else {
        if skill_file.parent() != Some(root) {
            return Err("The skill file is outside the managed skills root".to_string());
        }
        let expected = format!("{id}.md");
        if skill_file
            .file_name()
            .map(|name| name.to_string_lossy() == expected)
            .unwrap_or(false)
        {
            Ok(skill_file.to_path_buf())
        } else {
            Err("The skill file name does not match its ID".to_string())
        }
    }
}

fn collect_edit_files(info: &SkillInfo) -> Vec<SkillFileEdit> {
    if info.format != "directory" {
        return Vec::new();
    }
    let Some(directory) = Path::new(&info.path).parent() else {
        return Vec::new();
    };
    let mut files = Vec::new();
    collect_edit_files_inner(directory, directory, 0, &mut files);
    files.sort_by(|left, right| left.path.cmp(&right.path));
    files
}

fn collect_edit_files_inner(
    root: &Path,
    directory: &Path,
    depth: usize,
    files: &mut Vec<SkillFileEdit>,
) {
    if depth > MAX_SUPPORT_DEPTH || files.len() >= MAX_DRAFT_FILES {
        return;
    }
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    let mut entries = entries.filter_map(Result::ok).collect::<Vec<_>>();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.eq_ignore_ascii_case("node_modules") {
            continue;
        }
        if file_type.is_dir() {
            collect_edit_files_inner(root, &path, depth + 1, files);
            continue;
        }
        if !file_type.is_file() || path == root.join("SKILL.md") {
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
        if size > MAX_EDIT_FILE_BYTES {
            files.push(SkillFileEdit {
                path: relative,
                editable: false,
                content: None,
                size,
                error: Some(format!(
                    "This file is larger than {} KB and cannot be edited here",
                    MAX_EDIT_FILE_BYTES / 1024
                )),
            });
            continue;
        }
        match fs::read(&path).map(String::from_utf8) {
            Ok(Ok(content)) => files.push(SkillFileEdit {
                path: relative,
                editable: true,
                content: Some(content),
                size,
                error: None,
            }),
            Ok(Err(_)) => files.push(SkillFileEdit {
                path: relative,
                editable: false,
                content: None,
                size,
                error: Some("This is a binary file and cannot be edited here".to_string()),
            }),
            Err(error) => files.push(SkillFileEdit {
                path: relative,
                editable: false,
                content: None,
                size,
                error: Some(format!("Could not read the file: {error}")),
            }),
        }
    }
}

pub(crate) fn copy_directory(
    source: &Path,
    target: &Path,
    depth: usize,
    files: &mut usize,
    bytes: &mut u64,
    skip_hidden: bool,
) -> Result<(), String> {
    if depth > MAX_COPY_DEPTH {
        return Ok(());
    }
    let entries = fs::read_dir(source)
        .map_err(|error| format!("Could not read '{}': {error}", source.display()))?;
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git"
            || name == ".DS_Store"
            || name.eq_ignore_ascii_case("node_modules")
            || name.starts_with(".bradbit-skill-")
            || (skip_hidden && name.starts_with('.'))
        {
            continue;
        }
        let destination = target.join(&name);
        if file_type.is_dir() {
            fs::create_dir_all(&destination).map_err(|error| {
                format!(
                    "Could not create the support folder '{}': {error}",
                    destination.display()
                )
            })?;
            copy_directory(&path, &destination, depth + 1, files, bytes, skip_hidden)?;
        } else if file_type.is_file() {
            let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
            *files += 1;
            *bytes += size;
            if *files > MAX_COPY_FILES {
                return Err(format!(
                    "The skill has more than {MAX_COPY_FILES} support files"
                ));
            }
            if *bytes > MAX_COPY_BYTES {
                return Err("The skill support files exceed the 50 MB limit".to_string());
            }
            fs::copy(&path, &destination).map_err(|error| {
                format!(
                    "Could not copy the support file '{}': {error}",
                    path.display()
                )
            })?;
        }
    }
    Ok(())
}

pub(crate) fn write_atomic(path: &Path, content: &[u8]) -> Result<(), String> {
    if is_symlink(path) {
        return Err("Cannot write over a symbolic link".to_string());
    }
    let parent = path
        .parent()
        .ok_or_else(|| "The file has no parent folder".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create the destination folder: {error}"))?;
    let name = path
        .file_name()
        .ok_or_else(|| "The file name is not valid".to_string())?
        .to_string_lossy();
    let temp = parent.join(format!(".{}.bradbit-tmp-{}", name, unique_suffix()));
    let result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&temp)
            .map_err(|error| format!("Could not create the temporary file: {error}"))?;
        file.write_all(content)
            .map_err(|error| format!("Could not write the file: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("Could not sync the file: {error}"))?;
        fs::rename(&temp, path).map_err(|error| format!("Could not save the file: {error}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

pub(crate) fn remove_path(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("Could not inspect '{}': {error}", path.display()))?;
    if metadata.is_dir() {
        fs::remove_dir_all(path)
            .map_err(|error| format!("Could not delete '{}': {error}", path.display()))
    } else {
        fs::remove_file(path)
            .map_err(|error| format!("Could not delete '{}': {error}", path.display()))
    }
}

#[cfg(target_os = "macos")]
fn move_to_trash(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let manager = NSFileManager::defaultManager();
    manager
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|error| {
            format!(
                "Could not move '{}' to the Trash: {:?}",
                path.display(),
                error
            )
        })
}

#[cfg(not(target_os = "macos"))]
fn move_to_trash(_path: &Path) -> Result<(), String> {
    Err("The Trash is only available on macOS".to_string())
}

pub(crate) fn unique_sibling(parent: &Path, prefix: &str) -> Result<PathBuf, String> {
    for attempt in 0..100 {
        let candidate = parent.join(format!("{prefix}-{}-{attempt}", unique_suffix()));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }
    Err("Could not create a temporary name for the skill".to_string())
}

pub(crate) fn unique_suffix() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    format!("{}-{}", std::process::id(), nanos)
}

pub(crate) fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn draft(id: &str) -> SkillDraft {
        SkillDraft {
            id: id.to_string(),
            name: "Review".to_string(),
            description: "Review a draft".to_string(),
            aliases: vec!["check".to_string()],
            autoinvoke: true,
            disable_model_invocation: false,
            i18n: BTreeMap::new(),
            body: "# Review\n\nCheck the draft.\n".to_string(),
            files: Vec::new(),
            removed_files: Vec::new(),
        }
    }

    fn project() -> tempfile::TempDir {
        let directory = tempdir().unwrap();
        fs::create_dir_all(directory.path().join(".bradbit/skills")).unwrap();
        directory
    }

    #[test]
    fn creates_a_directory_skill_and_reads_it_back() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let created = save(Some(root), "project", None, None, &draft("review")).unwrap();
        assert_eq!(created.id, "review");
        assert!(created.effective);
        assert_eq!(created.aliases, vec!["check"]);
        assert!(created.autoinvoke);

        let path = Path::new(&created.path);
        assert_eq!(path.file_name().unwrap(), "SKILL.md");
        let raw = fs::read_to_string(path).unwrap();
        assert!(raw.contains("metadata:\n  opencode/autoinvoke: true"));
        assert!(raw.contains("# Review"));

        let loaded = load(Some(root), "project", "review").unwrap();
        assert_eq!(loaded.info.id, "review");
        assert_eq!(loaded.body.trim(), "# Review\n\nCheck the draft.");
        assert!(loaded.files.is_empty());
    }

    #[test]
    fn updates_body_and_support_files_without_touching_binary_files() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut initial = draft("review");
        initial.files = vec![SkillFileDraft {
            path: "references/policy.md".to_string(),
            content: "Old policy\n".to_string(),
        }];
        let created = save(Some(root), "project", None, None, &initial).unwrap();
        let skill_dir = Path::new(&created.path).parent().unwrap();
        fs::write(skill_dir.join("references/image.png"), [0, 159, 146, 150]).unwrap();

        let mut update = draft("review");
        update.body = "# Review\n\nUpdated body.\n".to_string();
        update.files = vec![SkillFileDraft {
            path: "references/checklist.md".to_string(),
            content: "Check continuity\n".to_string(),
        }];
        update.removed_files = vec!["references/policy.md".to_string()];
        let updated = save(Some(root), "project", Some("review"), None, &update).unwrap();

        let updated_dir = Path::new(&updated.path).parent().unwrap();
        assert!(!updated_dir.join("references/policy.md").exists());
        assert_eq!(
            fs::read_to_string(updated_dir.join("references/checklist.md")).unwrap(),
            "Check continuity\n"
        );
        assert_eq!(
            fs::read(updated_dir.join("references/image.png")).unwrap(),
            vec![0, 159, 146, 150]
        );
        let loaded = load(Some(root), "project", "review").unwrap();
        assert!(loaded.body.contains("Updated body."));
        let files = loaded
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.editable))
            .collect::<Vec<_>>();
        assert_eq!(
            files,
            vec![
                ("references/checklist.md", true),
                ("references/image.png", false)
            ]
        );
    }

    #[test]
    fn keeps_flat_files_flat_and_renames_them() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let skill_root = directory.path().join(".bradbit/skills");
        fs::write(
            skill_root.join("flat.md"),
            "---\nname: Flat\ndescription: A flat skill\n---\n\nOld\n",
        )
        .unwrap();

        let mut update = draft("flat");
        update.body = "New body\n".to_string();
        let updated = save(Some(root), "project", Some("flat"), None, &update).unwrap();
        assert!(updated.path.ends_with("flat.md"));
        assert!(fs::read_to_string(&updated.path)
            .unwrap()
            .contains("New body"));

        let mut renamed = update.clone();
        renamed.id = "renamed".to_string();
        let saved = save(Some(root), "project", Some("flat"), None, &renamed).unwrap();
        assert!(saved.path.ends_with("renamed.md"));
        assert!(!skill_root.join("flat.md").exists());
    }

    #[test]
    fn duplicates_compatibility_skills_and_copies_support_files() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let source = directory.path().join(".opencode/skills/third-party");
        fs::create_dir_all(source.join("templates")).unwrap();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: Third Party\ndescription: From elsewhere\n---\n\nBody\n",
        )
        .unwrap();
        fs::write(source.join("templates/structure.txt"), "Structure\n").unwrap();
        fs::write(source.join("templates/image.png"), [1, 2, 3]).unwrap();

        let catalog = skills::discover(Some(root)).unwrap();
        let third_party = catalog
            .skills
            .iter()
            .find(|skill| skill.id == "third-party")
            .unwrap();
        assert_eq!(third_party.source, "opencode");

        let mut copy = draft("third-party-copy");
        copy.name = "Third Party Copy".to_string();
        copy.body = "Body\n".to_string();
        let duplicated = save(Some(root), "project", None, Some(&third_party.path), &copy).unwrap();
        assert_eq!(duplicated.id, "third-party-copy");
        assert_eq!(duplicated.source, "kit");
        let copy_dir = Path::new(&duplicated.path).parent().unwrap();
        assert_eq!(
            fs::read_to_string(copy_dir.join("templates/structure.txt")).unwrap(),
            "Structure\n"
        );
        assert_eq!(
            fs::read(copy_dir.join("templates/image.png")).unwrap(),
            vec![1, 2, 3]
        );

        let loaded = load(Some(root), "project", "third-party-copy").unwrap();
        assert_eq!(loaded.body.trim(), "Body");
    }

    #[cfg(unix)]
    #[test]
    fn duplication_skips_symlinks() {
        use std::os::unix::fs::symlink;
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let source = directory.path().join(".opencode/skills/third-party");
        fs::create_dir_all(&source).unwrap();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: Third Party\ndescription: From elsewhere\n---\n\nBody\n",
        )
        .unwrap();
        let outside = directory.path().join("outside.txt");
        fs::write(&outside, "secret\n").unwrap();
        symlink(&outside, source.join("linked.txt")).unwrap();

        let copy = draft("third-party-copy");
        let duplicated = save(
            Some(root),
            "project",
            None,
            Some(&source.join("SKILL.md").to_string_lossy()),
            &copy,
        )
        .unwrap();
        let copy_dir = Path::new(&duplicated.path).parent().unwrap();
        assert!(!copy_dir.join("linked.txt").exists());
    }

    #[test]
    fn refuses_to_edit_third_party_skills_in_place() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let source = directory.path().join(".opencode/skills/third-party");
        fs::create_dir_all(&source).unwrap();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: Third Party\ndescription: From elsewhere\n---\n\nBody\n",
        )
        .unwrap();

        assert!(load(Some(root), "project", "third-party").is_err());
        assert!(save(
            Some(root),
            "project",
            Some("third-party"),
            None,
            &draft("third-party")
        )
        .is_err());
        assert!(delete(Some(root), "project", "third-party", false).is_err());
        assert!(source.join("SKILL.md").exists());
    }

    #[test]
    fn rejects_path_traversal_and_reserved_support_files() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        for path in [
            "../outside.md",
            "/etc/passwd",
            "folder/../../outside.md",
            ".hidden/file.md",
            "node_modules/package/index.js",
            "SKILL.md",
            "bad\\windows.md",
        ] {
            let mut invalid = draft("review");
            invalid.files = vec![SkillFileDraft {
                path: path.to_string(),
                content: "x".to_string(),
            }];
            assert!(
                save(Some(root), "project", None, None, &invalid).is_err(),
                "path should be rejected: {path}"
            );
        }
    }

    #[test]
    fn rejects_duplicate_ids_in_the_same_scope() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        save(Some(root), "project", None, None, &draft("review")).unwrap();
        let error = save(Some(root), "project", None, None, &draft("review")).unwrap_err();
        assert!(error.contains("already exists"));
    }

    #[test]
    fn rejects_saving_without_a_description() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut invalid = draft("review");
        invalid.description = "   ".to_string();
        assert!(save(Some(root), "project", None, None, &invalid).is_err());
    }

    #[test]
    fn deletes_an_owned_skill_but_leaves_compatibility_sources_alone() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let created = save(Some(root), "project", None, None, &draft("review")).unwrap();
        delete(Some(root), "project", "review", false).unwrap();
        assert!(!Path::new(&created.path).exists());

        let source = directory.path().join(".opencode/skills/third-party");
        fs::create_dir_all(&source).unwrap();
        fs::write(
            source.join("SKILL.md"),
            "---\nname: Third Party\ndescription: From elsewhere\n---\n",
        )
        .unwrap();
        assert!(delete(Some(root), "project", "third-party", false).is_err());
        assert!(source.join("SKILL.md").exists());
    }

    #[test]
    fn renders_localized_metadata_and_disable_model_invocation() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut value = draft("review");
        value.autoinvoke = false;
        value.disable_model_invocation = true;
        value.i18n.insert(
            "es".to_string(),
            SkillLocalized {
                name: Some("Revisión".to_string()),
                description: Some("Revisa un borrador".to_string()),
                aliases: vec!["revisar".to_string()],
            },
        );
        let created = save(Some(root), "project", None, None, &value).unwrap();
        assert!(!created.autoinvoke);
        assert!(created.disable_model_invocation);
        assert_eq!(created.i18n["es"].name.as_deref(), Some("Revisión"));
        assert_eq!(created.i18n["es"].aliases, vec!["revisar"]);
    }

    #[test]
    fn disabling_model_invocation_forces_autoinvoke_off() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut value = draft("review");
        value.autoinvoke = true;
        value.disable_model_invocation = true;
        let created = save(Some(root), "project", None, None, &value).unwrap();
        assert!(!created.autoinvoke);
        assert!(created.disable_model_invocation);
    }

    #[test]
    fn preserves_unknown_frontmatter_keys_when_editing_and_duplicating() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let skill_root = directory.path().join(".bradbit/skills");
        let review = skill_root.join("review");
        fs::create_dir_all(&review).unwrap();
        fs::write(
            review.join("SKILL.md"),
            "---\nname: Review\ndescription: Review a draft\nlicense: CC-BY\nmetadata:\n  owner: team\ni18n:\n  fr:\n    name: Révision\n    tone: formal\ncustom:\n  keep: true\n---\n\nBody\n",
        )
        .unwrap();

        let mut update = draft("review");
        update.name = "Review updated".to_string();
        update.body = "Updated body\n".to_string();
        update.i18n.insert(
            "fr".to_string(),
            SkillLocalized {
                name: Some("Révision".to_string()),
                description: None,
                aliases: Vec::new(),
            },
        );
        let saved = save(Some(root), "project", Some("review"), None, &update).unwrap();
        let raw = fs::read_to_string(&saved.path).unwrap();
        assert!(raw.contains("name: Review updated"));
        assert!(raw.contains("license: CC-BY"));
        assert!(raw.contains("owner: team"));
        assert!(raw.contains("tone: formal"));
        assert!(raw.contains("keep: true"));
        assert!(raw.contains("opencode/autoinvoke: true"));

        let mut copy = draft("review-copy");
        copy.name = "Review copy".to_string();
        copy.i18n.insert(
            "fr".to_string(),
            SkillLocalized {
                name: Some("Révision".to_string()),
                description: None,
                aliases: Vec::new(),
            },
        );
        let duplicated = save(Some(root), "project", None, Some(&saved.path), &copy).unwrap();
        let copied = fs::read_to_string(&duplicated.path).unwrap();
        assert!(copied.contains("name: Review copy"));
        assert!(copied.contains("license: CC-BY"));
        assert!(copied.contains("tone: formal"));
        assert!(copied.contains("keep: true"));
    }

    #[test]
    fn removes_a_localized_entry_when_it_is_cleared() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut initial = draft("review");
        initial.i18n.insert(
            "es".to_string(),
            SkillLocalized {
                name: Some("Revisión".to_string()),
                description: Some("Revisa un borrador".to_string()),
                aliases: vec!["revisar".to_string()],
            },
        );
        let created = save(Some(root), "project", None, None, &initial).unwrap();
        assert_eq!(created.i18n["es"].name.as_deref(), Some("Revisión"));

        let cleared = draft("review");
        let saved = save(Some(root), "project", Some("review"), None, &cleared).unwrap();
        assert!(saved.i18n.is_empty());
        let raw = fs::read_to_string(&saved.path).unwrap();
        assert!(!raw.contains("i18n:"));
    }

    #[test]
    fn preserves_unknown_keys_in_a_localization_without_known_fields() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let skill_root = directory.path().join(".bradbit/skills");
        let review = skill_root.join("review");
        fs::create_dir_all(&review).unwrap();
        fs::write(
            review.join("SKILL.md"),
            "---\nname: Review\ndescription: Review a draft\ni18n:\n  fr:\n    tone: formal\n---\n\nBody\n",
        )
        .unwrap();

        let mut update = draft("review");
        update.i18n.insert(
            "fr".to_string(),
            SkillLocalized {
                name: None,
                description: None,
                aliases: Vec::new(),
            },
        );
        let saved = save(Some(root), "project", Some("review"), None, &update).unwrap();
        let raw = fs::read_to_string(&saved.path).unwrap();
        assert!(raw.contains("tone: formal"));
    }

    #[test]
    fn renames_a_directory_skill_and_keeps_support_files() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut initial = draft("review");
        initial.files = vec![SkillFileDraft {
            path: "references/policy.md".to_string(),
            content: "Policy\n".to_string(),
        }];
        let created = save(Some(root), "project", None, None, &initial).unwrap();
        let old_dir = Path::new(&created.path).parent().unwrap().to_path_buf();

        let mut renamed = initial.clone();
        renamed.id = "review-renamed".to_string();
        let saved = save(Some(root), "project", Some("review"), None, &renamed).unwrap();
        assert!(!old_dir.exists());
        let new_dir = Path::new(&saved.path).parent().unwrap();
        assert_eq!(
            fs::read_to_string(new_dir.join("references/policy.md")).unwrap(),
            "Policy\n"
        );
        assert!(load(Some(root), "project", "review").is_err());
        assert!(load(Some(root), "project", "review-renamed").is_ok());
    }

    #[test]
    fn converts_a_flat_skill_to_a_directory_when_adding_files() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let skill_root = directory.path().join(".bradbit/skills");
        fs::write(
            skill_root.join("flat.md"),
            "---\nname: Flat\ndescription: A flat skill\n---\n\nOld\n",
        )
        .unwrap();

        let mut update = draft("flat");
        update.files = vec![SkillFileDraft {
            path: "references/checklist.md".to_string(),
            content: "Check\n".to_string(),
        }];
        let saved = save(Some(root), "project", Some("flat"), None, &update).unwrap();
        assert!(saved.path.ends_with("flat/SKILL.md"));
        assert!(!skill_root.join("flat.md").exists());
        assert_eq!(
            fs::read_to_string(skill_root.join("flat/references/checklist.md")).unwrap(),
            "Check\n"
        );
    }

    #[test]
    fn rejects_nested_skill_files_and_add_remove_conflicts() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        let mut nested = draft("review");
        nested.files = vec![SkillFileDraft {
            path: "guides/SKILL.md".to_string(),
            content: "Nested\n".to_string(),
        }];
        assert!(save(Some(root), "project", None, None, &nested).is_err());

        let mut conflict = draft("review");
        conflict.files = vec![SkillFileDraft {
            path: "references/policy.md".to_string(),
            content: "New\n".to_string(),
        }];
        conflict.removed_files = vec!["references/policy.md".to_string()];
        assert!(save(Some(root), "project", None, None, &conflict).is_err());
    }

    #[test]
    fn edit_keeps_the_same_id_even_with_a_compatibility_conflict() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        save(Some(root), "project", None, None, &draft("review")).unwrap();
        let third_party = directory.path().join(".opencode/skills/review");
        fs::create_dir_all(&third_party).unwrap();
        fs::write(
            third_party.join("SKILL.md"),
            "---\nname: Third Party\ndescription: From elsewhere\n---\n",
        )
        .unwrap();

        let mut update = draft("review");
        update.body = "Updated\n".to_string();
        let saved = save(Some(root), "project", Some("review"), None, &update).unwrap();
        assert!(fs::read_to_string(&saved.path).unwrap().contains("Updated"));
        assert!(saved.path.contains(".bradbit/skills/review"));
    }

    #[test]
    fn rejects_renaming_to_an_id_used_by_a_compatibility_source() {
        let directory = project();
        let root = directory.path().to_str().unwrap();
        save(Some(root), "project", None, None, &draft("review")).unwrap();
        let third_party = directory.path().join(".opencode/skills/other");
        fs::create_dir_all(&third_party).unwrap();
        fs::write(
            third_party.join("SKILL.md"),
            "---\nname: Other\ndescription: From elsewhere\n---\n",
        )
        .unwrap();

        let mut renamed = draft("other");
        renamed.name = "Review".to_string();
        let error = save(Some(root), "project", Some("review"), None, &renamed).unwrap_err();
        assert!(error.contains("already exists"));
    }
}
