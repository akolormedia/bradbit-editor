//! Import and export skill folders and ZIP packages.
//!
//! Imports are previewed before writing, are limited in size and depth, skip
//! hidden files and symlinks, and only write to the two app-managed roots.

use crate::skill_audit::{self, SkillAuditEvent};
use crate::skill_ops;
use crate::skills;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_FILES: usize = 500;
const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 50 * 1024 * 1024;
const MAX_SKILL_BYTES: u64 = 2 * 1024 * 1024;
const MAX_DEPTH: usize = 6;
const MAX_PATH_CHARS: usize = 512;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillImportFile {
    pub path: String,
    pub size: u64,
    pub binary: bool,
    /// Script-like files are listed and warned about, but never executed.
    pub script: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillImportPreview {
    pub source: String,
    pub source_kind: String,
    pub label: String,
    pub suggested_id: String,
    pub name: String,
    pub description: String,
    pub valid: bool,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
    pub files: Vec<SkillImportFile>,
    pub total_bytes: u64,
    pub has_binary: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillImportRequest {
    pub source: String,
    pub scope: String,
    pub id: String,
    #[serde(default)]
    pub strategy: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillExportResult {
    pub path: String,
    pub files: usize,
    pub bytes: u64,
}

#[derive(Debug)]
struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(prefix: &str) -> Result<Self, String> {
        let path = std::env::temp_dir().join(format!("{prefix}-{}", skill_ops::unique_suffix()));
        fs::create_dir_all(&path)
            .map_err(|error| format!("Could not create a temporary folder: {error}"))?;
        Ok(Self { path })
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

struct PreparedSource {
    root: PathBuf,
    kind: String,
    label: String,
    source: String,
    warnings: Vec<String>,
    _temp: Option<TempDir>,
}

struct ScannedSkill {
    files: Vec<SkillImportFile>,
    total_bytes: u64,
    has_binary: bool,
    name: String,
    description: String,
    errors: Vec<String>,
    warnings: Vec<String>,
}

#[derive(Default)]
struct FrontmatterInfo {
    name: Option<String>,
    description: Option<String>,
    errors: Vec<String>,
    warnings: Vec<String>,
}

pub fn analyze(source: &str) -> Result<SkillImportPreview, String> {
    let prepared = prepare_source(source)?;
    let scanned = scan_skill(&prepared)?;
    let suggested_id = suggested_id(&prepared.label);
    Ok(SkillImportPreview {
        source: prepared.source,
        source_kind: prepared.kind,
        label: prepared.label.clone(),
        suggested_id: suggested_id.clone(),
        name: scanned.name,
        description: scanned.description,
        valid: scanned.errors.is_empty(),
        errors: scanned.errors,
        warnings: scanned.warnings,
        files: scanned.files,
        total_bytes: scanned.total_bytes,
        has_binary: scanned.has_binary,
    })
}

pub fn import(
    project_root: Option<&str>,
    request: &SkillImportRequest,
) -> Result<skills::SkillInfo, String> {
    let id = request.id.trim().to_string();
    if !skills::valid_skill_id(&id) {
        return Err(
            "Skill IDs must use lowercase kebab-case and be at most 64 characters".to_string(),
        );
    }
    let strategy = if request.strategy.trim().is_empty() {
        "skip"
    } else {
        request.strategy.trim()
    };

    let prepared = prepare_source(&request.source)?;
    let scanned = scan_skill(&prepared)?;
    if !scanned.errors.is_empty() {
        return Err(scanned.errors.join("\n"));
    }

    let root = skill_ops::owned_root(project_root, &request.scope)?;
    let catalog = skills::discover(project_root)?;
    let conflict = catalog
        .skills
        .iter()
        .find(|skill| skill.id.eq_ignore_ascii_case(&id) && skill.scope == request.scope);
    let existing = skill_ops::find_skill_path(&root, &id).ok();

    let has_conflict = conflict.is_some() || existing.is_some();
    match strategy {
        "skip" => {
            if has_conflict {
                return Err(format!(
                    "A skill with the ID '{id}' already exists in the {} scope. Choose rename or replace",
                    request.scope
                ));
            }
        }
        "replace" => {
            if conflict.is_some() && existing.is_none() {
                return Err(
                    "The existing skill was not created by Bradbit. Choose rename or delete it outside the app"
                        .to_string(),
                );
            }
        }
        "rename" => {
            if has_conflict {
                return Err(format!(
                    "The ID '{id}' is already in use in the {} scope. Choose another ID",
                    request.scope
                ));
            }
        }
        other => return Err(format!("Unknown import strategy '{other}'")),
    }

    let target_dir = root.join(&id);
    let target_file = root.join(format!("{id}.md"));
    if (target_dir.exists() || target_file.exists()) && existing.is_none() {
        return Err(format!(
            "The destination for '{id}' already exists but is not a valid skill. Move it before importing"
        ));
    }

    let temp = skill_ops::unique_sibling(&root, ".bradbit-import-tmp")?;
    fs::create_dir_all(&temp)
        .map_err(|error| format!("Could not create the import folder: {error}"))?;
    let result = (|| -> Result<(), String> {
        copy_scanned_files(&prepared.root, &temp, &scanned.files)?;
        if !temp.join("SKILL.md").is_file() {
            return Err("The imported package does not contain a SKILL.md".to_string());
        }
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_dir_all(&temp);
        return Err(error);
    }

    let updating = existing.is_some() && strategy == "replace";
    let old_path = existing.as_deref().and_then(|path| {
        if path
            .file_name()
            .map(|name| name == "SKILL.md")
            .unwrap_or(false)
        {
            path.parent()
        } else {
            Some(path)
        }
    });
    if let Err(error) = skill_ops::commit_directory(&temp, &target_dir, old_path) {
        let _ = fs::remove_dir_all(&temp);
        return Err(error);
    }

    let catalog = skills::discover(project_root)?;
    let canonical =
        fs::canonicalize(target_dir.join("SKILL.md")).unwrap_or(target_dir.join("SKILL.md"));
    let imported = catalog
        .skills
        .into_iter()
        .find(|skill| {
            fs::canonicalize(&skill.path)
                .map(|path| path == canonical)
                .unwrap_or(false)
        })
        .ok_or_else(|| {
            "The skill was imported but could not be read back. Check the folder permissions"
                .to_string()
        })?;

    let _ = skill_audit::record(SkillAuditEvent::success(
        if updating { "update" } else { "install" },
        &request.scope,
        &imported.id,
        Some(prepared.source.clone()),
        scanned.files.len(),
        scanned.total_bytes,
    ));
    Ok(imported)
}

pub fn export(
    project_root: Option<&str>,
    path: &str,
    destination: &str,
    format: &str,
) -> Result<SkillExportResult, String> {
    let document = skills::read(project_root, path)?;
    let export_name = safe_export_name(&document.info.id);
    let source = Path::new(&document.info.path);
    let flat = document.info.format == "file";
    let source_root = if flat {
        source.to_path_buf()
    } else {
        source
            .parent()
            .ok_or_else(|| "The skill folder is not valid".to_string())?
            .to_path_buf()
    };
    let files = collect_export_files(&source_root, flat)?;
    match format {
        "folder" => export_folder(&source_root, flat, &files, destination, &export_name),
        "zip" => export_zip(&source_root, flat, &files, destination, &export_name),
        other => Err(format!("Unknown export format '{other}'")),
    }
}

fn prepare_source(source: &str) -> Result<PreparedSource, String> {
    let path = PathBuf::from(source);
    let metadata = fs::symlink_metadata(&path)
        .map_err(|error| format!("Could not open '{}': {error}", path.display()))?;
    if metadata.file_type().is_symlink() {
        return Err("Symbolic links cannot be imported as skills".to_string());
    }
    if metadata.is_dir() {
        let root = resolve_skill_root(&path)?;
        let label = root
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "skill".to_string());
        return Ok(PreparedSource {
            root,
            kind: "folder".to_string(),
            label,
            source: source.to_string(),
            warnings: Vec::new(),
            _temp: None,
        });
    }
    if !metadata.is_file() {
        return Err("Select a skill folder or a .zip file".to_string());
    }
    if !path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("zip"))
        .unwrap_or(false)
    {
        return Err("Select a skill folder or a .zip file".to_string());
    }

    let temp = TempDir::new("bradbit-skill-import")?;
    let warnings = extract_zip(&path, &temp.path)?;
    let root = resolve_skill_root(&temp.path)?;
    let label = if root == temp.path {
        path.file_stem()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "skill".to_string())
    } else {
        root.file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "skill".to_string())
    };
    Ok(PreparedSource {
        root,
        kind: "zip".to_string(),
        label,
        source: source.to_string(),
        warnings,
        _temp: Some(temp),
    })
}

fn resolve_skill_root(folder: &Path) -> Result<PathBuf, String> {
    let root_file = folder.join("SKILL.md");
    if root_file.is_file() && !skill_ops::is_symlink(&root_file) {
        return Ok(folder.to_path_buf());
    }
    let entries = fs::read_dir(folder)
        .map_err(|error| format!("Could not read '{}': {error}", folder.display()))?;
    let mut candidates = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() || file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.eq_ignore_ascii_case("node_modules") {
            continue;
        }
        let skill_file = path.join("SKILL.md");
        if skill_file.is_file() && !skill_ops::is_symlink(&skill_file) {
            candidates.push(path);
        }
    }
    match candidates.len() {
        1 => Ok(candidates.remove(0)),
        0 => Err(
            "No SKILL.md found. Select a skill folder or a folder that contains one skill"
                .to_string(),
        ),
        _ => Err(
            "More than one skill was found. Select the folder of the skill you want to import"
                .to_string(),
        ),
    }
}

fn extract_zip(source: &Path, destination: &Path) -> Result<Vec<String>, String> {
    let file = fs::File::open(source)
        .map_err(|error| format!("Could not open '{}': {error}", source.display()))?;
    let mut archive =
        ZipArchive::new(file).map_err(|error| format!("Could not read the ZIP file: {error}"))?;
    let mut warnings = Vec::new();
    let mut seen = HashSet::new();
    let mut files = 0usize;
    let mut total = 0u64;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| format!("Could not read a ZIP entry: {error}"))?;
        if entry.is_dir() {
            continue;
        }
        if entry.is_symlink() {
            warnings.push(format!("Skipped the symbolic link '{}'", entry.name()));
            continue;
        }
        let Some(enclosed) = entry.enclosed_name() else {
            return Err(format!(
                "The ZIP contains an unsafe path: '{}'",
                entry.name()
            ));
        };
        let Some(relative) = normalize_import_path(&enclosed.to_string_lossy(), true, false)?
        else {
            continue;
        };
        if !seen.insert(relative.to_lowercase()) {
            return Err(format!(
                "The ZIP contains the file '{}' more than once",
                relative
            ));
        }
        files += 1;
        if files > MAX_FILES {
            return Err(format!("The package has more than {MAX_FILES} files"));
        }
        let target = destination.join(&relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("Could not create the import folder: {error}"))?;
        }
        let mut output = fs::File::create(&target)
            .map_err(|error| format!("Could not write '{}': {error}", target.display()))?;
        let mut limited = entry.take(MAX_FILE_BYTES + 1);
        let written = std::io::copy(&mut limited, &mut output)
            .map_err(|error| format!("Could not extract '{}': {error}", relative))?;
        if written > MAX_FILE_BYTES {
            return Err(format!("The file '{}' exceeds the 10 MB limit", relative));
        }
        total += written;
        if total > MAX_TOTAL_BYTES {
            return Err("The package exceeds the 50 MB limit".to_string());
        }
    }
    Ok(warnings)
}

fn scan_skill(prepared: &PreparedSource) -> Result<ScannedSkill, String> {
    let mut files = Vec::new();
    let mut total_bytes = 0u64;
    let mut has_binary = false;
    let mut errors = Vec::new();
    let mut warnings = prepared.warnings.clone();
    let mut skill_content: Option<String> = None;

    walk_skill_files(
        &prepared.root,
        &prepared.root,
        0,
        &mut files,
        &mut total_bytes,
        &mut has_binary,
        &mut errors,
        &mut warnings,
        &mut skill_content,
    )?;

    if !files.iter().any(|file| file.path == "SKILL.md") {
        errors.push("The package does not contain a SKILL.md at its root".to_string());
    }
    let suggested = suggested_id(&prepared.label);
    let frontmatter = match skill_content {
        Some(content) => parse_frontmatter(&content),
        None => FrontmatterInfo::default(),
    };
    errors.extend(frontmatter.errors);
    warnings.extend(frontmatter.warnings);
    let name = frontmatter
        .name
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| suggested.clone());
    let description = frontmatter.description.unwrap_or_default();

    Ok(ScannedSkill {
        files,
        total_bytes,
        has_binary,
        name,
        description,
        errors,
        warnings,
    })
}

fn copy_scanned_files(
    root: &Path,
    destination: &Path,
    files: &[SkillImportFile],
) -> Result<(), String> {
    let mut total = 0u64;
    for file in files {
        let source = root.join(&file.path);
        let metadata = fs::symlink_metadata(&source)
            .map_err(|error| format!("Could not read '{}': {error}", file.path))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(format!(
                "The package file '{}' changed while it was being imported",
                file.path
            ));
        }
        if metadata.len() > MAX_FILE_BYTES {
            return Err(format!("The file '{}' exceeds the 10 MB limit", file.path));
        }
        total += metadata.len();
        if total > MAX_TOTAL_BYTES {
            return Err("The package exceeds the 50 MB limit".to_string());
        }
        let target = destination.join(&file.path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("Could not create the import folder: {error}"))?;
        }
        let copied = fs::copy(&source, &target)
            .map_err(|error| format!("Could not copy '{}': {error}", file.path))?;
        if copied != metadata.len() {
            return Err(format!(
                "The package file '{}' changed while it was being imported",
                file.path
            ));
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn walk_skill_files(
    root: &Path,
    directory: &Path,
    depth: usize,
    files: &mut Vec<SkillImportFile>,
    total_bytes: &mut u64,
    has_binary: &mut bool,
    errors: &mut Vec<String>,
    warnings: &mut Vec<String>,
    skill_content: &mut Option<String>,
) -> Result<(), String> {
    if depth > MAX_DEPTH {
        errors.push(format!(
            "The skill has folders nested more than {MAX_DEPTH} levels"
        ));
        return Ok(());
    }
    let entries = fs::read_dir(directory)
        .map_err(|error| format!("Could not read '{}': {error}", directory.display()))?;
    let mut entries = entries.filter_map(Result::ok).collect::<Vec<_>>();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            warnings.push(format!(
                "Skipped the symbolic link '{}'",
                path.strip_prefix(root).unwrap_or(&path).display()
            ));
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || name == ".DS_Store"
            || name == "__MACOSX"
            || name.eq_ignore_ascii_case("node_modules")
        {
            continue;
        }
        if file_type.is_dir() {
            if name.eq_ignore_ascii_case("SKILL.md") {
                errors.push(format!("'{}' cannot be a folder name", path.display()));
                continue;
            }
            walk_skill_files(
                root,
                &path,
                depth + 1,
                files,
                total_bytes,
                has_binary,
                errors,
                warnings,
                skill_content,
            )?;
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let relative = match normalize_import_path(&relative, true, true) {
            Ok(Some(relative)) => relative,
            Ok(None) => continue,
            Err(error) => {
                errors.push(error);
                continue;
            }
        };
        let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
        if size > MAX_FILE_BYTES {
            errors.push(format!("The file '{}' exceeds the 10 MB limit", relative));
            continue;
        }
        if files.len() >= MAX_FILES {
            errors.push(format!("The package has more than {MAX_FILES} files"));
            continue;
        }
        *total_bytes += size;
        if *total_bytes > MAX_TOTAL_BYTES {
            errors.push("The package exceeds the 50 MB limit".to_string());
        }
        let binary = if relative == "SKILL.md" {
            if size > MAX_SKILL_BYTES {
                errors.push("SKILL.md exceeds the 2 MB limit".to_string());
                false
            } else {
                match fs::read(&path).and_then(|bytes| {
                    String::from_utf8(bytes).map_err(|error| {
                        std::io::Error::new(std::io::ErrorKind::InvalidData, error)
                    })
                }) {
                    Ok(content) => {
                        *skill_content = Some(content);
                        false
                    }
                    Err(error) => {
                        errors.push(format!("Could not read SKILL.md as UTF-8: {error}"));
                        false
                    }
                }
            }
        } else {
            match is_binary_file(&path) {
                Ok(binary) => binary,
                Err(error) => {
                    warnings.push(format!("Could not inspect '{}': {error}", relative));
                    false
                }
            }
        };
        if binary {
            *has_binary = true;
        }
        let script = !binary && is_script_file(&path, &relative);
        files.push(SkillImportFile {
            path: relative,
            size,
            binary,
            script,
        });
    }
    Ok(())
}

fn normalize_import_path(
    raw: &str,
    allow_root_skill: bool,
    reject_nested_skill: bool,
) -> Result<Option<String>, String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > MAX_PATH_CHARS {
        return Err("The package contains an empty or too long file path".to_string());
    }
    if raw.contains('\\') {
        return Err(format!(
            "The package uses an unsupported path separator: '{raw}'"
        ));
    }
    let path = Path::new(raw);
    if path.is_absolute() {
        return Err(format!("The package contains an absolute path: '{raw}'"));
    }
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::CurDir => continue,
            Component::Normal(value) => {
                let value = value.to_string_lossy().to_string();
                if value.is_empty() || value == "." {
                    continue;
                }
                if value.starts_with('.') {
                    return Ok(None);
                }
                if value.eq_ignore_ascii_case("node_modules") {
                    return Ok(None);
                }
                if value.chars().any(|character| character.is_control()) {
                    return Err("The package contains a file with control characters".to_string());
                }
                parts.push(value);
            }
            _ => {
                return Err(format!("The package contains an unsafe path: '{raw}'"));
            }
        }
    }
    if parts.is_empty() {
        return Ok(None);
    }
    if parts.len() > MAX_DEPTH {
        return Err(format!(
            "The package nests files more than {MAX_DEPTH} levels deep"
        ));
    }
    let skill_at_end = parts
        .last()
        .map(|part| part.eq_ignore_ascii_case("SKILL.md"))
        .unwrap_or(false);
    if reject_nested_skill && skill_at_end && !(allow_root_skill && parts.len() == 1) {
        return Err(format!(
            "The package contains another SKILL.md at '{}'. Only the root SKILL.md is allowed",
            parts.join("/")
        ));
    }
    Ok(Some(parts.join("/")))
}

fn parse_frontmatter(raw: &str) -> FrontmatterInfo {
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let mut lines = raw.split_inclusive('\n');
    let Some(first) = lines.next() else {
        return FrontmatterInfo {
            warnings: vec!["The SKILL.md is empty and has no frontmatter".to_string()],
            ..FrontmatterInfo::default()
        };
    };
    if first.trim_end() != "---" {
        return FrontmatterInfo {
            warnings: vec![
                "The SKILL.md has no frontmatter. Add a name and description before publishing it"
                    .to_string(),
            ],
            ..FrontmatterInfo::default()
        };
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
        return FrontmatterInfo {
            errors: vec!["The SKILL.md frontmatter is not closed with ---".to_string()],
            ..FrontmatterInfo::default()
        };
    }
    let value: serde_yaml::Value = match serde_yaml::from_str(&frontmatter) {
        Ok(value) => value,
        Err(error) => {
            return FrontmatterInfo {
                errors: vec![format!("Invalid SKILL.md frontmatter: {error}")],
                ..FrontmatterInfo::default()
            }
        }
    };
    let Some(mapping) = value.as_mapping() else {
        return FrontmatterInfo {
            errors: vec!["The SKILL.md frontmatter must be a YAML object".to_string()],
            ..FrontmatterInfo::default()
        };
    };
    let mut errors = Vec::new();
    let name = match mapping.get(serde_yaml::Value::String("name".to_string())) {
        Some(serde_yaml::Value::String(value)) => {
            let value = value.trim();
            (!value.is_empty()).then(|| value.to_string())
        }
        Some(_) => {
            errors.push("The SKILL.md name must be a string".to_string());
            None
        }
        None => None,
    };
    let description = match mapping.get(serde_yaml::Value::String("description".to_string())) {
        Some(serde_yaml::Value::String(value)) => {
            let value = value.trim();
            (!value.is_empty()).then(|| value.to_string())
        }
        Some(_) => {
            errors.push("The SKILL.md description must be a string".to_string());
            None
        }
        None => None,
    };
    let mut warnings = Vec::new();
    if name.is_none() && errors.is_empty() {
        warnings.push("The SKILL.md has no name; the ID will be used".to_string());
    }
    if description.is_none() && errors.is_empty() {
        warnings.push(
            "The SKILL.md has no description; the agent will not see the skill in its available list"
                .to_string(),
        );
    }
    FrontmatterInfo {
        name,
        description,
        errors,
        warnings,
    }
}

fn is_binary_file(path: &Path) -> Result<bool, String> {
    let mut file = fs::File::open(path)
        .map_err(|error| format!("Could not open '{}': {error}", path.display()))?;
    let mut buffer = [0u8; 8192];
    let read = file
        .read(&mut buffer)
        .map_err(|error| format!("Could not read '{}': {error}", path.display()))?;
    Ok(buffer[..read].contains(&0))
}

fn is_script_file(path: &Path, relative: &str) -> bool {
    let extension = Path::new(relative)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if matches!(
        extension.as_str(),
        "sh" | "bash"
            | "zsh"
            | "fish"
            | "py"
            | "rb"
            | "pl"
            | "php"
            | "js"
            | "mjs"
            | "cjs"
            | "ts"
            | "ps1"
            | "bat"
            | "cmd"
            | "applescript"
            | "scpt"
    ) {
        return true;
    }
    let has_shebang = fs::File::open(path)
        .and_then(|mut file| {
            let mut magic = [0u8; 2];
            file.read_exact(&mut magic).map(|()| &magic == b"#!")
        })
        .unwrap_or(false);
    if has_shebang {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(metadata) = fs::metadata(path) {
            if metadata.permissions().mode() & 0o111 != 0 {
                return true;
            }
        }
    }
    false
}

fn suggested_id(label: &str) -> String {
    let slug = slugify(label);
    if slug.is_empty() {
        "skill".to_string()
    } else {
        slug
    }
}

fn slugify(value: &str) -> String {
    let mut slug = String::new();
    let mut last_dash = false;
    for character in value.chars() {
        let character = match character {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'Á' | 'À' | 'Ä' | 'Â' | 'Ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'Ó' | 'Ò' | 'Ö' | 'Ô' | 'Õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            'ç' | 'Ç' => 'c',
            other => other,
        };
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
    }
    let slug = slug.trim_end_matches('-');
    slug.chars()
        .take(64)
        .collect::<String>()
        .trim_end_matches('-')
        .to_string()
}

fn safe_export_name(id: &str) -> String {
    if skills::valid_skill_id(id) {
        id.to_string()
    } else {
        suggested_id(id)
    }
}

struct ExportFile {
    relative: String,
    path: PathBuf,
    size: u64,
}

fn collect_export_files(root: &Path, flat: bool) -> Result<Vec<ExportFile>, String> {
    if flat {
        let metadata = fs::metadata(root)
            .map_err(|error| format!("Could not read '{}': {error}", root.display()))?;
        return Ok(vec![ExportFile {
            relative: "SKILL.md".to_string(),
            path: root.to_path_buf(),
            size: metadata.len(),
        }]);
    }
    let mut files = Vec::new();
    let mut total = 0u64;
    collect_export_files_inner(root, root, 0, &mut files, &mut total)?;
    if files.is_empty() {
        return Err("The skill folder is empty".to_string());
    }
    Ok(files)
}

fn collect_export_files_inner(
    root: &Path,
    directory: &Path,
    depth: usize,
    files: &mut Vec<ExportFile>,
    total: &mut u64,
) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Err(format!(
            "The skill has folders nested more than {MAX_DEPTH} levels"
        ));
    }
    let entries = fs::read_dir(directory)
        .map_err(|error| format!("Could not read '{}': {error}", directory.display()))?;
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
        if name.starts_with('.') || name == "__MACOSX" || name.eq_ignore_ascii_case("node_modules")
        {
            continue;
        }
        if file_type.is_dir() {
            collect_export_files_inner(root, &path, depth + 1, files, total)?;
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .to_string();
        if relative.contains('\\') {
            return Err(format!(
                "The skill contains a file with an unsupported path separator: '{relative}'"
            ));
        }
        let relative = relative.replace('\\', "/");
        let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
        if size > MAX_FILE_BYTES {
            return Err(format!("The file '{}' exceeds the 10 MB limit", relative));
        }
        if files.len() >= MAX_FILES {
            return Err(format!("The skill has more than {MAX_FILES} files"));
        }
        *total += size;
        if *total > MAX_TOTAL_BYTES {
            return Err("The skill support files exceed the 50 MB limit".to_string());
        }
        files.push(ExportFile {
            relative,
            path,
            size,
        });
    }
    Ok(())
}

fn export_folder(
    source_root: &Path,
    flat: bool,
    files: &[ExportFile],
    destination: &str,
    export_name: &str,
) -> Result<SkillExportResult, String> {
    let destination = Path::new(destination);
    fs::create_dir_all(destination)
        .map_err(|error| format!("Could not create the export folder: {error}"))?;
    let target = destination.join(export_name);
    if target.exists() {
        return Err(format!(
            "The folder '{}' already exists. Choose another destination",
            target.display()
        ));
    }
    let temp = skill_ops::unique_sibling(destination, ".bradbit-export")?;
    fs::create_dir_all(&temp)
        .map_err(|error| format!("Could not create the export folder: {error}"))?;
    let result = (|| -> Result<u64, String> {
        let mut bytes = 0u64;
        if flat {
            let target_file = temp.join("SKILL.md");
            fs::copy(source_root, &target_file)
                .map_err(|error| format!("Could not copy SKILL.md: {error}"))?;
            bytes += fs::metadata(&target_file).map(|m| m.len()).unwrap_or(0);
        } else {
            for file in files {
                let target_file = temp.join(&file.relative);
                if let Some(parent) = target_file.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|error| format!("Could not create the export folder: {error}"))?;
                }
                fs::copy(&file.path, &target_file)
                    .map_err(|error| format!("Could not copy '{}': {error}", file.relative))?;
                bytes += file.size;
            }
        }
        Ok(bytes)
    })();
    let bytes = match result {
        Ok(bytes) => bytes,
        Err(error) => {
            let _ = fs::remove_dir_all(&temp);
            return Err(error);
        }
    };
    if let Err(error) = fs::rename(&temp, &target) {
        let _ = fs::remove_dir_all(&temp);
        return Err(format!("Could not finish the export: {error}"));
    }
    Ok(SkillExportResult {
        path: target.to_string_lossy().to_string(),
        files: files.len(),
        bytes,
    })
}

fn export_zip(
    source_root: &Path,
    flat: bool,
    files: &[ExportFile],
    destination: &str,
    export_name: &str,
) -> Result<SkillExportResult, String> {
    let destination = Path::new(destination);
    if !destination
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("zip"))
        .unwrap_or(false)
    {
        return Err("The export file must use the .zip extension".to_string());
    }
    let parent = destination
        .parent()
        .ok_or_else(|| "The export destination is not valid".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create the export folder: {error}"))?;
    let temp = skill_ops::unique_sibling(parent, ".bradbit-export")?;
    let file = fs::File::create(&temp)
        .map_err(|error| format!("Could not create the ZIP file: {error}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let result = (|| -> Result<u64, String> {
        let mut bytes = 0u64;
        if flat {
            zip.start_file(format!("{export_name}/SKILL.md"), options)
                .map_err(|error| format!("Could not write the ZIP file: {error}"))?;
            let mut source = fs::File::open(source_root)
                .map_err(|error| format!("Could not open SKILL.md: {error}"))?;
            std::io::copy(&mut source, &mut zip)
                .map_err(|error| format!("Could not write SKILL.md: {error}"))?;
            bytes += fs::metadata(source_root).map(|m| m.len()).unwrap_or(0);
        } else {
            for file in files {
                let name = format!("{export_name}/{}", file.relative);
                zip.start_file(name, options)
                    .map_err(|error| format!("Could not write the ZIP file: {error}"))?;
                let mut source = fs::File::open(&file.path)
                    .map_err(|error| format!("Could not open '{}': {error}", file.relative))?;
                std::io::copy(&mut source, &mut zip)
                    .map_err(|error| format!("Could not write '{}': {error}", file.relative))?;
                bytes += file.size;
            }
        }
        zip.finish()
            .map_err(|error| format!("Could not finish the ZIP file: {error}"))?;
        Ok(bytes)
    })();
    let bytes = match result {
        Ok(bytes) => bytes,
        Err(error) => {
            let _ = fs::remove_file(&temp);
            return Err(error);
        }
    };
    if destination.exists() {
        let _ = fs::remove_file(destination);
    }
    if let Err(error) = fs::rename(&temp, destination) {
        let _ = fs::remove_file(&temp);
        return Err(format!("Could not finish the export: {error}"));
    }
    Ok(SkillExportResult {
        path: destination.to_string_lossy().to_string(),
        files: files.len(),
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;
    use tempfile::tempdir;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn project() -> tempfile::TempDir {
        let directory = tempdir().unwrap();
        fs::create_dir_all(directory.path().join(".bradbit/skills")).unwrap();
        directory
    }

    fn write_skill(root: &Path, id: &str, name: &str, description: &str, body: &str) {
        fs::create_dir_all(root.join(id)).unwrap();
        fs::write(
            root.join(id).join("SKILL.md"),
            format!("---\nname: {name}\ndescription: {description}\n---\n\n{body}\n"),
        )
        .unwrap();
    }

    fn make_zip(path: &Path, entries: &[(&str, &[u8])]) {
        let file = fs::File::create(path).unwrap();
        let mut archive = ZipWriter::new(file);
        for (name, content) in entries {
            archive
                .start_file(*name, SimpleFileOptions::default())
                .unwrap();
            archive.write_all(content).unwrap();
        }
        archive.finish().unwrap();
    }

    fn request(source: &Path, scope: &str, id: &str, strategy: &str) -> SkillImportRequest {
        SkillImportRequest {
            source: source.to_string_lossy().to_string(),
            scope: scope.to_string(),
            id: id.to_string(),
            strategy: strategy.to_string(),
        }
    }

    #[test]
    fn analyzes_a_folder_and_finds_support_files() {
        let source = tempdir().unwrap();
        write_skill(source.path(), "review", "Review", "Review a draft", "Body");
        fs::create_dir_all(source.path().join("review/references")).unwrap();
        fs::write(
            source.path().join("review/references/checklist.md"),
            "Check\n",
        )
        .unwrap();
        fs::write(source.path().join("review/image.png"), [0u8, 1, 2]).unwrap();
        fs::create_dir_all(source.path().join("review/scripts")).unwrap();
        fs::write(
            source.path().join("review/scripts/check.sh"),
            "#!/bin/sh\necho check\n",
        )
        .unwrap();

        let preview = analyze(source.path().to_str().unwrap()).unwrap();
        assert_eq!(preview.source_kind, "folder");
        assert_eq!(preview.label, "review");
        assert_eq!(preview.suggested_id, "review");
        assert_eq!(preview.name, "Review");
        assert_eq!(preview.description, "Review a draft");
        assert!(preview.valid);
        assert!(preview.errors.is_empty());
        assert_eq!(preview.files.len(), 4);
        assert!(preview.has_binary);
        assert!(preview
            .files
            .iter()
            .any(|file| file.path == "references/checklist.md"));
        assert!(preview
            .files
            .iter()
            .any(|file| file.path == "scripts/check.sh" && file.script));
        assert!(
            !preview
                .files
                .iter()
                .find(|file| file.path == "references/checklist.md")
                .unwrap()
                .script
        );
    }

    #[test]
    fn analyzes_a_zip_with_a_top_level_folder() {
        let directory = tempdir().unwrap();
        let zip = directory.path().join("review.zip");
        make_zip(
            &zip,
            &[
                (
                    "review/SKILL.md",
                    b"---\nname: Zip Review\ndescription: From a zip\n---\n\nBody\n",
                ),
                ("review/references/checklist.md", b"Check\n"),
            ],
        );

        let preview = analyze(zip.to_str().unwrap()).unwrap();
        assert_eq!(preview.source_kind, "zip");
        assert_eq!(preview.label, "review");
        assert_eq!(preview.name, "Zip Review");
        assert_eq!(
            preview
                .files
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["SKILL.md", "references/checklist.md"]
        );
    }

    #[test]
    fn analyzes_a_zip_with_root_files_using_the_zip_name() {
        let directory = tempdir().unwrap();
        let zip = directory.path().join("Root Skill.zip");
        make_zip(
            &zip,
            &[
                (
                    "SKILL.md",
                    b"---\nname: Root\ndescription: Root level\n---\n",
                ),
                ("references/notes.md", b"Notes\n"),
            ],
        );

        let preview = analyze(zip.to_str().unwrap()).unwrap();
        assert_eq!(preview.label, "Root Skill");
        assert_eq!(preview.suggested_id, "root-skill");
        assert_eq!(preview.files.len(), 2);
    }

    #[test]
    fn rejects_unsafe_zip_paths() {
        let directory = tempdir().unwrap();
        let zip = directory.path().join("evil.zip");
        make_zip(
            &zip,
            &[
                ("SKILL.md", b"---\nname: Evil\ndescription: Bad\n---\n"),
                ("../outside.md", b"Outside\n"),
            ],
        );
        let error = analyze(zip.to_str().unwrap()).unwrap_err();
        assert!(error.to_lowercase().contains("unsafe") || error.contains(".."));
    }

    #[test]
    fn rejects_packages_over_the_file_and_size_limits() {
        let source = tempdir().unwrap();
        write_skill(source.path(), "review", "Review", "Desc", "Body");
        let many = source.path().join("review/many");
        fs::create_dir_all(&many).unwrap();
        for index in 0..MAX_FILES {
            fs::write(many.join(format!("{index}.txt")), "x").unwrap();
        }
        let preview = analyze(source.path().join("review").to_str().unwrap()).unwrap();
        assert!(!preview.valid);
        assert!(preview
            .errors
            .iter()
            .any(|error| error.contains("more than 500 files")));

        let large = source.path().join("review/large.bin");
        let file = fs::File::create(&large).unwrap();
        file.set_len(MAX_FILE_BYTES + 1).unwrap();
        let preview = analyze(source.path().join("review").to_str().unwrap()).unwrap();
        assert!(!preview.valid);
        assert!(preview
            .errors
            .iter()
            .any(|error| error.contains("10 MB limit")));
    }

    #[test]
    fn rejects_invalid_frontmatter_and_nested_skills() {
        let source = tempdir().unwrap();
        write_skill(source.path(), "broken", "Broken", "Desc", "Body");
        fs::write(
            source.path().join("broken/SKILL.md"),
            "---\nname: [broken\n---\n",
        )
        .unwrap();
        let preview = analyze(source.path().join("broken").to_str().unwrap()).unwrap();
        assert!(!preview.valid);
        assert!(!preview.errors.is_empty());

        let nested = tempdir().unwrap();
        write_skill(nested.path(), "nested", "Nested", "Desc", "Body");
        fs::create_dir_all(nested.path().join("nested/examples")).unwrap();
        fs::write(
            nested.path().join("nested/examples/SKILL.md"),
            "---\nname: Nested example\ndescription: Example\n---\n",
        )
        .unwrap();
        let preview = analyze(nested.path().join("nested").to_str().unwrap()).unwrap();
        assert!(!preview.valid);
        assert!(preview
            .errors
            .iter()
            .any(|error| error.contains("another SKILL.md")));
    }

    #[test]
    fn hidden_files_and_symlinks_are_skipped() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink;
        let source = tempdir().unwrap();
        write_skill(source.path(), "review", "Review", "Desc", "Body");
        fs::write(source.path().join("review/.env"), "SECRET=1").unwrap();
        fs::create_dir_all(source.path().join("review/.hidden")).unwrap();
        fs::write(source.path().join("review/.hidden/notes.md"), "Hidden").unwrap();
        #[cfg(unix)]
        symlink(
            source.path().join("review/SKILL.md"),
            source.path().join("review/linked.md"),
        )
        .unwrap();

        let preview = analyze(source.path().join("review").to_str().unwrap()).unwrap();
        assert!(preview.valid);
        assert!(preview
            .files
            .iter()
            .all(|file| !file.path.starts_with('.') && file.path != "linked.md"));
        #[cfg(unix)]
        assert!(preview
            .warnings
            .iter()
            .any(|warning| warning.contains("symbolic link")));
    }

    #[test]
    fn imports_replaces_renames_and_blocks_conflicts() {
        let project = project();
        let root = project.path().to_str().unwrap();
        let source = tempdir().unwrap();
        write_skill(source.path(), "review", "Review", "Review a draft", "First");
        fs::create_dir_all(source.path().join("review/references")).unwrap();
        fs::write(
            source.path().join("review/references/checklist.md"),
            "Check\n",
        )
        .unwrap();

        let imported = import(
            Some(root),
            &request(&source.path().join("review"), "project", "review", "skip"),
        )
        .unwrap();
        assert_eq!(imported.id, "review");
        assert!(Path::new(&imported.path).exists());
        assert!(Path::new(&imported.path)
            .parent()
            .unwrap()
            .join("references/checklist.md")
            .exists());

        assert!(import(
            Some(root),
            &request(&source.path().join("review"), "project", "review", "skip",),
        )
        .is_err());
        assert!(import(
            Some(root),
            &request(&source.path().join("review"), "project", "review", "rename",),
        )
        .is_err());

        fs::write(
            source.path().join("review/SKILL.md"),
            "---\nname: Review\ndescription: Review a draft\n---\n\nSecond\n",
        )
        .unwrap();
        let replaced = import(
            Some(root),
            &request(
                &source.path().join("review"),
                "project",
                "review",
                "replace",
            ),
        )
        .unwrap();
        let replaced_content = fs::read_to_string(&replaced.path).unwrap();
        assert!(replaced_content.contains("Second"));

        let renamed = import(
            Some(root),
            &request(
                &source.path().join("review"),
                "project",
                "review-copy",
                "rename",
            ),
        )
        .unwrap();
        assert_eq!(renamed.id, "review-copy");
    }

    #[test]
    fn refuses_to_replace_a_compatibility_skill() {
        let project = project();
        let root = project.path().to_str().unwrap();
        let compatibility = project.path().join(".opencode/skills/third-party");
        fs::create_dir_all(&compatibility).unwrap();
        fs::write(
            compatibility.join("SKILL.md"),
            "---\nname: Third Party\ndescription: Compatibility\n---\n",
        )
        .unwrap();
        let source = tempdir().unwrap();
        write_skill(
            source.path(),
            "third-party",
            "Third Party",
            "Import",
            "Body",
        );

        let error = import(
            Some(root),
            &request(
                &source.path().join("third-party"),
                "project",
                "third-party",
                "replace",
            ),
        )
        .unwrap_err();
        assert!(error.contains("not created by Bradbit"));
        assert!(compatibility.join("SKILL.md").exists());
    }

    #[test]
    fn exports_and_reimports_a_zip_round_trip() {
        let project = project();
        let root = project.path().to_str().unwrap();
        let source = tempdir().unwrap();
        write_skill(source.path(), "review", "Review", "Desc", "Body");
        fs::create_dir_all(source.path().join("review/assets")).unwrap();
        fs::write(source.path().join("review/assets/cover.png"), [0u8, 1, 2]).unwrap();
        let imported = import(
            Some(root),
            &request(&source.path().join("review"), "project", "review", "skip"),
        )
        .unwrap();

        let export_dir = tempdir().unwrap();
        let zip_path = export_dir.path().join("review-export.zip");
        let zip_result = export(
            Some(root),
            &imported.path,
            zip_path.to_str().unwrap(),
            "zip",
        )
        .unwrap();
        assert_eq!(zip_result.files, 2);
        assert!(zip_path.exists());

        let preview = analyze(zip_path.to_str().unwrap()).unwrap();
        assert!(preview.valid);
        assert_eq!(preview.suggested_id, "review");
        let reimported = import(
            Some(root),
            &request(zip_path.as_path(), "project", "review-export", "rename"),
        )
        .unwrap();
        let reimported_dir = Path::new(&reimported.path).parent().unwrap();
        assert_eq!(
            fs::read(reimported_dir.join("assets/cover.png")).unwrap(),
            vec![0u8, 1, 2]
        );

        let folder_parent = tempdir().unwrap();
        let folder_result = export(
            Some(root),
            &imported.path,
            folder_parent.path().to_str().unwrap(),
            "folder",
        )
        .unwrap();
        let exported_dir = Path::new(&folder_result.path);
        assert!(exported_dir.join("SKILL.md").exists());
        assert!(exported_dir.join("assets/cover.png").exists());
        assert!(export(
            Some(root),
            &imported.path,
            folder_parent.path().to_str().unwrap(),
            "folder",
        )
        .is_err());
    }

    #[test]
    fn missing_description_warns_but_does_not_block_the_preview() {
        let source = tempdir().unwrap();
        fs::create_dir_all(source.path().join("plain")).unwrap();
        fs::write(
            source.path().join("plain/SKILL.md"),
            "---\nname: Plain\n---\n\nBody\n",
        )
        .unwrap();
        let preview = analyze(source.path().join("plain").to_str().unwrap()).unwrap();
        assert!(preview.valid);
        assert!(preview
            .warnings
            .iter()
            .any(|warning| warning.contains("description")));
    }

    #[test]
    fn imports_a_zip_and_skips_hidden_files() {
        let project = project();
        let root = project.path().to_str().unwrap();
        let directory = tempdir().unwrap();
        let zip = directory.path().join("hidden.zip");
        make_zip(
            &zip,
            &[
                (
                    "hidden/SKILL.md",
                    b"---\nname: Hidden\ndescription: Desc\n---\n",
                ),
                ("hidden/.env", b"SECRET=1"),
                ("hidden/references/notes.md", b"Notes\n"),
            ],
        );
        let imported = import(
            Some(root),
            &request(zip.as_path(), "project", "hidden", "skip"),
        )
        .unwrap();
        let skill_dir = Path::new(&imported.path).parent().unwrap();
        assert!(!skill_dir.join(".env").exists());
        assert!(skill_dir.join("references/notes.md").exists());
    }
}
