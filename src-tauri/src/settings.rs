use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_RECENTS: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ByokProvider {
    pub id: String,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub env_var: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub language: String,
    pub theme: String,
    #[serde(default = "default_color_theme")]
    pub color_theme: String,
    pub font_size: u32,
    pub word_wrap: bool,
    pub line_numbers: bool,
    #[serde(default = "default_true")]
    pub fountain_autocomplete: bool,
    #[serde(default = "default_true")]
    pub fountain_visual_mode: bool,
    #[serde(default = "default_fountain_column_width")]
    pub fountain_column_width: u32,
    #[serde(default = "default_fountain_font")]
    pub fountain_font: String,
    #[serde(default = "default_true")]
    pub follow_active_file: bool,
    #[serde(default = "default_true")]
    pub context_tips: bool,
    pub show_config_files: bool,
    #[serde(default)]
    pub show_developer_options: bool,
    #[serde(default)]
    pub git_developer_terms: bool,
    #[serde(default)]
    pub git_author_name: String,
    #[serde(default)]
    pub git_author_email: String,
    #[serde(default)]
    pub hidden_models: Vec<String>,
    #[serde(default)]
    pub recent_models: Vec<String>,
    #[serde(default)]
    pub search_ai_model: String,
    #[serde(default = "default_search_ai_effort")]
    pub search_ai_effort: String,
    #[serde(default = "default_terminal_command")]
    pub terminal_command: String,
    #[serde(default)]
    pub byok_providers: Vec<ByokProvider>,
}

fn default_terminal_command() -> String {
    "shell".to_string()
}

fn default_search_ai_effort() -> String {
    "low".to_string()
}

fn default_color_theme() -> String {
    "bradbit".to_string()
}

fn default_fountain_column_width() -> u32 {
    64
}

fn default_fountain_font() -> String {
    "mono".to_string()
}

fn default_true() -> bool {
    true
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "es".to_string(),
            theme: "dark".to_string(),
            color_theme: default_color_theme(),
            font_size: 15,
            word_wrap: true,
            line_numbers: false,
            fountain_autocomplete: true,
            fountain_visual_mode: true,
            fountain_column_width: default_fountain_column_width(),
            fountain_font: default_fountain_font(),
            follow_active_file: true,
            context_tips: true,
            show_config_files: false,
            show_developer_options: false,
            git_developer_terms: false,
            git_author_name: String::new(),
            git_author_email: String::new(),
            hidden_models: Vec::new(),
            recent_models: Vec::new(),
            search_ai_model: String::new(),
            search_ai_effort: default_search_ai_effort(),
            terminal_command: default_terminal_command(),
            byok_providers: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub name: String,
    pub last_opened: String,
}

pub(crate) fn config_dir() -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("BRADBIT_CONFIG_DIR") {
        let p = PathBuf::from(custom);
        fs::create_dir_all(&p).map_err(|e| e.to_string())?;
        return Ok(p);
    }
    let base = dirs::config_dir().ok_or_else(|| "Configuration directory not found".to_string())?;
    let dir = base.join("Bradbit");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create the Bradbit directory: {}", e))?;
    Ok(dir)
}

pub fn load_settings() -> Result<AppSettings, String> {
    let path = config_dir()?.join("settings.json");
    if !path.exists() {
        return Ok(AppSettings::default());
    }
    let raw =
        fs::read_to_string(&path).map_err(|e| format!("Error leyendo settings.json: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Invalid settings.json: {}", e))
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = config_dir()?.join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| format!("Could not save settings.json: {}", e))
}

pub fn list_recent_projects() -> Result<Vec<RecentProject>, String> {
    let path = config_dir()?.join("recent-projects.json");
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).unwrap_or_default();
    let list: Vec<RecentProject> = serde_json::from_str(&raw).unwrap_or_default();
    Ok(list
        .into_iter()
        .filter(|r| PathBuf::from(&r.path).is_dir())
        .collect())
}

pub fn record_recent_project(project_path: &str, name: &str) -> Result<Vec<RecentProject>, String> {
    let mut current = list_recent_projects().unwrap_or_default();
    current.retain(|item| item.path != project_path);
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string());
    current.insert(
        0,
        RecentProject {
            path: project_path.to_string(),
            name: name.to_string(),
            last_opened: ts,
        },
    );
    current.truncate(MAX_RECENTS);
    let path = config_dir()?.join("recent-projects.json");
    let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(current)
}

pub fn remove_recent_project(project_path: &str) -> Result<Vec<RecentProject>, String> {
    let mut current = list_recent_projects().unwrap_or_default();
    current.retain(|item| item.path != project_path);
    let path = config_dir()?.join("recent-projects.json");
    let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn saves_and_loads_settings_and_recents() {
        let cfg_tmp = TempDir::new().unwrap();
        let proj_tmp = TempDir::new().unwrap();
        std::env::set_var("BRADBIT_CONFIG_DIR", cfg_tmp.path());

        let defaults = load_settings().unwrap();
        assert_eq!(defaults.language, "es");
        assert!(!defaults.show_config_files);
        assert_eq!(defaults.fountain_column_width, 64);
        assert_eq!(defaults.fountain_font, "mono");

        let updated = AppSettings {
            language: "en".to_string(),
            theme: "light".to_string(),
            color_theme: "nord".to_string(),
            font_size: 18,
            word_wrap: false,
            line_numbers: true,
            fountain_autocomplete: false,
            fountain_visual_mode: false,
            fountain_column_width: 72,
            fountain_font: "courier".to_string(),
            follow_active_file: false,
            context_tips: false,
            show_config_files: true,
            show_developer_options: true,
            git_developer_terms: true,
            git_author_name: "Ada".to_string(),
            git_author_email: "ada@example.com".to_string(),
            hidden_models: vec!["openai/gpt-5".to_string()],
            recent_models: vec!["opencode-go/deepseek-v4.1-flash".to_string()],
            search_ai_model: "deepseek/deepseek-flash".to_string(),
            search_ai_effort: "high".to_string(),
            terminal_command: "opencode".to_string(),
            byok_providers: vec![ByokProvider {
                id: "deepseek".to_string(),
                name: "DeepSeek".to_string(),
                kind: "deepseek".to_string(),
                base_url: None,
                model: None,
                env_var: "DEEPSEEK_API_KEY".to_string(),
            }],
        };
        save_settings(&updated).unwrap();
        assert_eq!(load_settings().unwrap(), updated);

        let proj_path = proj_tmp.path().to_str().unwrap();
        let recents = record_recent_project(proj_path, "mi-guion").unwrap();
        assert_eq!(recents.len(), 1);
        assert_eq!(recents[0].name, "mi-guion");

        let after_remove = remove_recent_project(proj_path).unwrap();
        assert!(after_remove.is_empty());
    }

    #[test]
    fn loads_legacy_settings_without_git_author_fields() {
        let raw = r#"{
            "language": "es",
            "theme": "dark",
            "fontSize": 15,
            "wordWrap": true,
            "lineNumbers": false,
            "showConfigFiles": false
        }"#;
        let parsed: AppSettings = serde_json::from_str(raw).unwrap();
        assert_eq!(parsed.git_author_name, "");
        assert_eq!(parsed.git_author_email, "");
        assert!(parsed.hidden_models.is_empty());
        assert!(parsed.recent_models.is_empty());
        assert!(parsed.search_ai_model.is_empty());
        assert_eq!(parsed.search_ai_effort, "low");
        assert_eq!(parsed.terminal_command, "shell");
        assert_eq!(parsed.color_theme, "bradbit");
        assert_eq!(parsed.fountain_column_width, 64);
        assert_eq!(parsed.fountain_font, "mono");
        assert!(parsed.context_tips);
        assert!(parsed.byok_providers.is_empty());
    }
}
