pub mod app_channel;
pub mod book_pdf;
pub mod brand;
pub mod byok;
pub mod cancel;
pub mod docx_export;
pub mod epub_export;
pub mod fdx;
pub mod folder_pdf;
pub mod fountain;
pub mod fs_ops;
pub mod git;
pub mod git_assistant;
pub mod github;
pub mod kit;
pub mod language;
pub mod line_diff;
pub mod menu;
pub mod migration;
pub mod opencode;
pub mod pty;
pub mod search;
pub mod settings;
pub mod skill_activation;
pub mod skill_audit;
pub mod skill_ops;
pub mod skill_transfer;
pub mod skills;
pub mod templates;
pub mod updater;
pub mod watcher;
pub mod welcome;
pub mod workspace_state;

use line_diff::diff_line_hunks;

use fs_ops::{FileTreeNode, OpenedFolder};
use menu::{MenuContext, MenuUiState};
use settings::{AppSettings, RecentProject};
use tauri::{Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn load_settings() -> Result<AppSettings, String> {
    settings::load_settings()
}

#[tauri::command]
fn migration_status() -> Result<migration::MigrationStatus, String> {
    migration::data_migration_status(app_channel::channel())
}

#[tauri::command]
fn migrate_legacy_data() -> Result<migration::MigrationReport, String> {
    if !migration::migration_enabled() {
        return Err("Data migration is only available in the Lukuma app.".to_string());
    }
    migration::migrate_data(app_channel::channel())
}

#[tauri::command]
fn migrate_legacy_keychain() -> Result<migration::KeychainMigrationReport, String> {
    if !migration::migration_enabled() {
        return Err("Keychain migration is only available in the Lukuma app.".to_string());
    }
    let settings = settings::load_settings()?;
    migration::migrate_keychain(app_channel::channel(), &settings)
}

#[tauri::command]
fn save_settings(settings: AppSettings) -> Result<AppSettings, String> {
    settings::save_settings(&settings)?;
    language::write_policy(&settings.language)?;
    Ok(settings)
}

#[tauri::command]
fn list_recent_projects() -> Result<Vec<RecentProject>, String> {
    settings::list_recent_projects()
}

#[tauri::command]
fn remove_recent_project(path: String) -> Result<Vec<RecentProject>, String> {
    settings::remove_recent_project(&path)
}

#[tauri::command]
fn refresh_menu(app: tauri::AppHandle, state: MenuUiState) -> Result<(), String> {
    let native_menu = menu::build_menu(&app, &state).map_err(|err| err.to_string())?;
    app.set_menu(native_menu).map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
fn export_fountain_pdf(
    app: tauri::AppHandle,
    root: String,
    rel_path: String,
    content: String,
) -> Result<String, String> {
    let output = fountain::export_to_project(&root, &rel_path, &content)?;
    app.opener()
        .open_path(&output, None::<&str>)
        .map_err(|e| format!("PDF saved to {} but could not be opened: {}", output, e))?;
    Ok(output)
}

#[tauri::command]
fn export_markdown_docx(
    app: tauri::AppHandle,
    root: String,
    rel_path: String,
    content: String,
    title: String,
    author: String,
) -> Result<String, String> {
    let output = docx_export::export_to_project(&root, &rel_path, &content, &title, &author)?;
    app.opener()
        .open_path(&output, None::<&str>)
        .map_err(|e| format!("DOCX saved to {} but could not be opened: {}", output, e))?;
    Ok(output)
}

#[tauri::command]
fn export_markdown_epub(
    app: tauri::AppHandle,
    root: String,
    rel_path: String,
    content: String,
    title: String,
    author: String,
    language: String,
) -> Result<String, String> {
    let output =
        epub_export::export_to_project(&root, &rel_path, &content, &title, &author, &language)?;
    app.opener()
        .open_path(&output, None::<&str>)
        .map_err(|e| format!("EPUB saved to {} but could not be opened: {}", output, e))?;
    Ok(output)
}

#[tauri::command]
fn export_folder_pdf(
    app: tauri::AppHandle,
    root: String,
    rel_folder: String,
    title: String,
    author: String,
) -> Result<folder_pdf::FolderPdfResult, folder_pdf::FolderPdfError> {
    let result = folder_pdf::export_to_project(&root, &rel_folder, &title, &author)?;
    let target = if result.outputs.len() == 1 {
        result.outputs[0].clone()
    } else {
        std::path::Path::new(&result.outputs[0])
            .parent()
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_else(|| result.outputs[0].clone())
    };
    app.opener()
        .open_path(&target, None::<&str>)
        .unwrap_or_else(|error| {
            eprintln!(
                "PDFs saved to {} but could not be opened: {}",
                target, error
            );
        });
    Ok(result)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn search_in_folder(
    root: String,
    query: String,
    max_results: usize,
    include_config: bool,
    case_sensitive: bool,
    whole_word: bool,
    regex: bool,
) -> Result<Vec<search::SearchMatch>, String> {
    search::search_in_folder(
        &root,
        &query,
        max_results,
        include_config,
        case_sensitive,
        whole_word,
        regex,
    )
}

#[tauri::command]
fn list_templates() -> Result<Vec<templates::TemplateInfo>, String> {
    templates::list_templates()
}

#[tauri::command]
fn create_project_from_template(
    template_id: String,
    name: String,
    destination: String,
) -> Result<templates::CreatedProject, String> {
    templates::create_project_from_template(&template_id, &name, &destination)
}

#[tauri::command]
fn welcome_prepare_workspace(
    templates: Vec<welcome::WelcomeTemplate>,
) -> Result<welcome::WelcomeWorkspace, String> {
    welcome::prepare_workspace(&templates)
}

#[tauri::command]
fn welcome_read_project_request() -> Result<Option<welcome::WelcomeProjectRequest>, String> {
    welcome::read_project_request()
}

#[tauri::command]
fn welcome_cleanup_workspace() -> Result<(), String> {
    welcome::cleanup_workspace()
}

#[tauri::command]
fn save_current_as_template(
    folder_path: String,
    name: String,
) -> Result<templates::TemplateInfo, String> {
    templates::save_folder_as_template(&folder_path, &name)
}

#[tauri::command]
fn open_templates_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = templates::user_templates_dir()?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Could not open the templates folder: {}", e))
}

/// Resolves a project-relative path and checks that it exists inside the
/// opened folder. Kept separate from the `open` process so the safety rules
/// are unit-testable.
fn reveal_target(root: &str, rel_path: &str) -> Result<std::path::PathBuf, String> {
    let root_path = std::fs::canonicalize(root)
        .map_err(|e| format!("Could not open the folder '{}': {}", root, e))?;
    if !root_path.is_dir() {
        return Err(format!("The path '{}' is not a folder", root));
    }
    let target = fs_ops::resolve_safe_relative(&root_path, rel_path)?;
    if !target.exists() {
        return Err(format!("The path '{}' does not exist", rel_path));
    }
    Ok(target)
}

#[tauri::command]
fn reveal_in_finder(root: String, rel_path: String) -> Result<(), String> {
    let target = reveal_target(&root, &rel_path)?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&target)
            .status()
            .map_err(|e| format!("Could not show the file in Finder: {}", e))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = target;
        Err("Show in Finder is only available on macOS".to_string())
    }
}

/// Converts the Final Draft file selected by the native dialog into Fountain.
#[tauri::command]
fn convert_fdx_file(path: String) -> Result<String, String> {
    fdx::convert_path(&path)
}

/// Reads the DOCX selected by the native file dialog and returns it as base64.
/// The extension check keeps the command scoped to the import flow; the file
/// is converted to Markdown and discarded.
#[tauri::command]
fn read_docx_file(path: String) -> Result<String, String> {
    if !path.to_ascii_lowercase().ends_with(".docx") {
        return Err("Only .docx files can be imported".to_string());
    }
    let metadata =
        std::fs::metadata(&path).map_err(|e| format!("Could not read the Word document: {}", e))?;
    if metadata.len() > 50 * 1024 * 1024 {
        return Err("The Word document is larger than 50 MB".to_string());
    }
    let bytes =
        std::fs::read(&path).map_err(|e| format!("Could not read the Word document: {}", e))?;
    use base64::Engine as _;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
fn start_watching(
    app: tauri::AppHandle,
    state: tauri::State<watcher::WatcherState>,
    root: String,
) -> Result<(), String> {
    let app = app.clone();
    let service = watcher::WatcherService::start(&root, move |event| {
        let _ = app.emit(watcher::FS_CHANGE_EVENT, event);
    })?;
    let mut slot = state
        .0
        .lock()
        .map_err(|_| "Could not lock the watcher".to_string())?;
    *slot = Some(service);
    Ok(())
}

#[tauri::command]
fn stop_watching(state: tauri::State<watcher::WatcherState>) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "Could not lock the watcher".to_string())?
        .take();
    Ok(())
}

#[tauri::command]
fn git_status(root: String) -> Result<git::api::GitStatus, String> {
    git::api::status(&root)
}

#[tauri::command]
fn git_engine_status() -> Result<git::GitEngineStatus, String> {
    git::engine_status().map_err(|error| error.to_string())
}

#[tauri::command]
fn git_init(root: String) -> Result<git::api::GitStatus, String> {
    git::api::init(&root)
}

#[tauri::command]
fn git_diff_file(root: String, rel_path: String) -> Result<String, String> {
    git::api::diff_file(&root, &rel_path)
}

#[tauri::command]
fn git_restore_file(root: String, rel_path: String) -> Result<git::api::GitStatus, String> {
    git::api::restore_file(&root, &rel_path)
}

#[tauri::command]
fn git_head_file(root: String, rel_path: String) -> Result<Option<String>, String> {
    git::api::head_file(&root, &rel_path)
}

#[tauri::command]
fn git_branch_file(
    root: String,
    branch: String,
    rel_path: String,
) -> Result<Option<String>, String> {
    git::api::branch_file(&root, &branch, &rel_path)
}

#[tauri::command]
fn git_blame_file(root: String, rel_path: String) -> Result<Vec<git::api::GitBlameLine>, String> {
    git::api::blame_file(&root, &rel_path)
}

#[tauri::command]
fn git_discard_file(root: String, rel_path: String) -> Result<git::api::DiscardResult, String> {
    git::api::discard_file(&root, &rel_path)
}

#[tauri::command]
fn git_save_version(
    root: String,
    message: String,
    author_name: String,
    author_email: String,
) -> Result<git::api::GitStatus, String> {
    git::api::save_version(&root, &message, &author_name, &author_email)
}

#[tauri::command]
fn git_diff_stats(root: String, scope: String) -> Result<Vec<git::api::GitFileChange>, String> {
    git::api::diff_stats(&root, &scope)
}

#[tauri::command]
fn git_stage(root: String, paths: Vec<String>) -> Result<git::api::GitStatus, String> {
    git::api::stage(&root, &paths)
}

#[tauri::command]
fn git_unstage(root: String, paths: Vec<String>) -> Result<git::api::GitStatus, String> {
    git::api::unstage(&root, &paths)
}

#[tauri::command]
fn git_stage_all(root: String) -> Result<git::api::GitStatus, String> {
    git::api::stage_all(&root)
}

#[tauri::command]
fn git_unstage_all(root: String) -> Result<git::api::GitStatus, String> {
    git::api::unstage_all(&root)
}

#[tauri::command]
fn git_commit_staged(
    root: String,
    message: String,
    author_name: String,
    author_email: String,
) -> Result<git::api::GitStatus, String> {
    git::api::commit_staged(&root, &message, &author_name, &author_email)
}

#[tauri::command]
fn git_history(root: String, limit: usize) -> Result<Vec<git::api::GitCommit>, String> {
    git::api::history(&root, limit)
}

#[tauri::command]
fn git_commit_files(
    root: String,
    commit_id: String,
) -> Result<Vec<git::api::GitCommitFile>, String> {
    git::api::commit_files(&root, &commit_id)
}

#[tauri::command]
fn git_restore_from_commit(
    root: String,
    commit_id: String,
    rel_path: String,
) -> Result<git::api::GitStatus, String> {
    git::api::restore_from_commit(&root, &commit_id, &rel_path)
}

#[tauri::command]
fn git_branches(root: String) -> Result<Vec<git::api::GitBranch>, String> {
    git::api::branches(&root)
}

#[tauri::command]
fn git_create_branch(root: String, name: String) -> Result<git::api::GitStatus, String> {
    git::api::create_branch(&root, &name)
}

#[tauri::command]
fn git_checkout_branch(root: String, name: String) -> Result<git::api::GitStatus, String> {
    git::api::checkout_branch(&root, &name)
}

fn session_github_token(
    state: &tauri::State<github::secrets::GitHubSecrets>,
) -> Result<Option<String>, String> {
    let token = state.token().map_err(|err| err.to_string())?;
    if let Some(value) = &token {
        github::secrets::validate_github_token(value).map_err(|err| err.to_string())?;
    }
    Ok(token)
}

#[tauri::command]
fn git_remotes(root: String) -> Result<Vec<git::api::GitRemote>, String> {
    git::api::remotes(&root)
}

#[tauri::command]
fn git_add_remote(
    root: String,
    name: String,
    url: String,
) -> Result<Vec<git::api::GitRemote>, String> {
    git::api::add_remote(&root, &name, &url)
}

#[tauri::command]
fn git_fetch(
    root: String,
    remote: String,
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<git::api::GitStatus, String> {
    let token = session_github_token(&state)?;
    git::api::fetch(&root, &remote, token.as_deref())
}

#[tauri::command]
fn git_push(
    root: String,
    remote: String,
    branch: String,
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<git::api::GitStatus, String> {
    let token = session_github_token(&state)?;
    git::api::push(&root, &remote, &branch, token.as_deref())
}

#[tauri::command]
fn git_pull(
    root: String,
    remote: String,
    branch: String,
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<git::api::GitStatus, String> {
    let token = session_github_token(&state)?;
    git::api::pull(&root, &remote, &branch, token.as_deref())
}

#[tauri::command]
fn github_set_token(
    token: String,
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<(), String> {
    state.save(&token).map_err(|err| err.to_string())
}

#[tauri::command]
fn github_clear_token(state: tauri::State<github::secrets::GitHubSecrets>) -> Result<(), String> {
    state.clear().map_err(|err| err.to_string())
}

#[tauri::command]
fn github_token_status(
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<bool, String> {
    state.has_token().map_err(|err| err.to_string())
}

fn github_client(
    state: &tauri::State<github::secrets::GitHubSecrets>,
) -> Result<github::GitHubClient, String> {
    let token = state
        .token()
        .map_err(|err| err.to_string())?
        .ok_or_else(|| "Connect your GitHub account in Settings".to_string())?;
    github::secrets::validate_github_token(&token).map_err(|err| err.to_string())?;
    #[allow(unused_mut)]
    let mut config = github::GitHubConfig::github_com(token);
    // Debug-only override so the full UI can be exercised against a local
    // mock GitHub server. Release builds always talk to api.github.com.
    #[cfg(debug_assertions)]
    if let Ok(base) = std::env::var("BRADBIT_GITHUB_API_BASE_URL") {
        let base = base.trim();
        if !base.is_empty() {
            config = config.with_base_url(base);
        }
    }
    Ok(github::GitHubClient::new(config))
}

#[tauri::command]
fn github_verify_account(
    state: tauri::State<github::secrets::GitHubSecrets>,
) -> Result<github::User, String> {
    github_client(&state)?
        .authenticated_user()
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn github_get_repository(
    state: tauri::State<github::secrets::GitHubSecrets>,
    owner: String,
    repo: String,
) -> Result<github::Repository, String> {
    github_client(&state)?
        .get_repository(&owner, &repo)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn github_create_repository(
    state: tauri::State<github::secrets::GitHubSecrets>,
    name: String,
    is_private: bool,
    description: Option<String>,
) -> Result<github::Repository, String> {
    let mut input = github::NewRepository::new(name);
    if is_private {
        input = input.private();
    }
    input.description = description;
    github_client(&state)?
        .create_repository(&input)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn github_list_branches(
    state: tauri::State<github::secrets::GitHubSecrets>,
    owner: String,
    repo: String,
    max_pages: usize,
) -> Result<Vec<github::Branch>, String> {
    github_client(&state)?
        .list_branches(&owner, &repo, max_pages)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn github_list_pull_requests(
    state: tauri::State<github::secrets::GitHubSecrets>,
    owner: String,
    repo: String,
    pr_state: String,
    max_pages: usize,
) -> Result<Vec<github::PullRequest>, String> {
    github_client(&state)?
        .list_pull_requests(&owner, &repo, &pr_state, max_pages)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn github_create_pull_request(
    state: tauri::State<github::secrets::GitHubSecrets>,
    owner: String,
    repo: String,
    title: String,
    head: String,
    base: String,
    body: Option<String>,
) -> Result<github::PullRequest, String> {
    let input = github::NewPullRequest {
        title,
        head,
        base,
        body,
    };
    github_client(&state)?
        .create_pull_request(&owner, &repo, &input)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn byok_status(
    secrets: tauri::State<byok::ByokSecrets>,
) -> Result<Vec<byok::ByokProviderStatus>, String> {
    let settings = settings::load_settings()?;
    byok::statuses(&settings, &secrets)
}

#[tauri::command]
async fn byok_complete(
    provider_id: String,
    model: Option<String>,
    prompt: String,
    effort: Option<String>,
    secrets: tauri::State<'_, byok::ByokSecrets>,
) -> Result<String, String> {
    let settings = settings::load_settings()?;
    let provider = settings
        .byok_providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .cloned()
        .ok_or_else(|| "The selected provider is not configured".to_string())?;
    let key = secrets
        .get(&provider_id)?
        .ok_or_else(|| "Connect a model before using AI notes".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        byok::complete(
            &provider,
            model.as_deref(),
            &key,
            &prompt,
            effort.as_deref(),
        )
    })
    .await
    .map_err(|error| format!("The AI request failed: {error}"))?
}

#[tauri::command]
fn byok_set_key(
    provider_id: String,
    key: String,
    secrets: tauri::State<byok::ByokSecrets>,
) -> Result<(), String> {
    secrets.set(&provider_id, &key)
}

#[tauri::command]
fn byok_delete_key(
    provider_id: String,
    secrets: tauri::State<byok::ByokSecrets>,
) -> Result<(), String> {
    secrets.delete(&provider_id)
}

#[tauri::command]
fn byok_test_connection(
    provider: byok::ByokTestProvider,
    key: String,
) -> Result<byok::ByokTestResult, String> {
    byok::test_connection(&provider, &key)
}

#[tauri::command]
fn opencode_start(
    app: tauri::AppHandle,
    root: String,
    state: tauri::State<opencode::OpenCodeState>,
    secrets: tauri::State<byok::ByokSecrets>,
) -> Result<(), String> {
    let settings = settings::load_settings()?;
    let mut env = byok::runtime_env(&settings, &secrets)?;
    let data_dir = settings::config_dir()?;
    std::fs::create_dir_all(app_channel::runtime_root(&data_dir))
        .map_err(|error| format!("Could not create the runtime data directory: {error}"))?;
    env.extend(app_channel::runtime_env(&data_dir));
    let policy = language::write_policy(&settings.language)?;
    let general_skills = git_assistant::write_skill()?;
    let base_config = byok::config_content(&settings, Some(&policy), Some(&general_skills))?;
    let skill_rules = skill_activation::effective_rules(Some(&root)).unwrap_or_else(|error| {
        eprintln!("Could not load skill activation: {error}");
        std::collections::BTreeMap::new()
    });
    let config_content = skill_activation::merge_permissions(base_config.as_deref(), &skill_rules)?;
    state.start(&app, &root, &env, config_content.as_deref())
}

#[tauri::command]
fn opencode_stop(state: tauri::State<opencode::OpenCodeState>) -> Result<(), String> {
    state.stop();
    Ok(())
}

fn ensure_skills_enabled(
    state: &opencode::OpenCodeState,
    skills: &[opencode::PromptSkill],
) -> Result<(), String> {
    if skills.is_empty() {
        return Ok(());
    }
    let Some(root) = state.root() else {
        return Ok(());
    };
    let ids: Vec<String> = skills.iter().map(|skill| skill.id.clone()).collect();
    match skill_activation::disabled_skill(Some(&root), &ids)? {
        Some(id) => Err(format!("Skill is disabled: {id}")),
        None => Ok(()),
    }
}

#[tauri::command]
fn opencode_send(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    text: String,
    skills: Option<Vec<opencode::PromptSkill>>,
) -> Result<(), String> {
    let skills = skills.unwrap_or_default();
    ensure_skills_enabled(&state, &skills)?;
    state.send(&session_id, &text, &skills)
}

#[tauri::command]
fn opencode_abort(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
) -> Result<bool, String> {
    state.abort(&session_id)
}

#[tauri::command]
fn pty_start(
    app: tauri::AppHandle,
    state: tauri::State<pty::PtyState>,
    root: String,
    command: String,
    cols: u16,
    rows: u16,
) -> Result<pty::PtyStartResult, String> {
    let id = state.next_id();
    let output_app = app.clone();
    let output_id = id.clone();
    let exit_app = app.clone();
    let exit_id = id.clone();
    state.start(
        pty::PtyStartOptions {
            id,
            root,
            command,
            cols,
            rows,
        },
        move |data| {
            let _ = output_app.emit(
                pty::OUTPUT_EVENT,
                pty::PtyOutputEvent {
                    id: output_id.clone(),
                    data,
                },
            );
        },
        move |code| {
            let _ = exit_app.emit(
                pty::EXIT_EVENT,
                pty::PtyExitEvent {
                    id: exit_id.clone(),
                    code,
                },
            );
        },
    )
}

#[tauri::command]
fn pty_write(state: tauri::State<pty::PtyState>, id: String, data: String) -> Result<(), String> {
    state.write(&id, &data)
}

#[tauri::command]
fn pty_resize(
    state: tauri::State<pty::PtyState>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.resize(&id, cols, rows)
}

#[tauri::command]
fn pty_stop(state: tauri::State<pty::PtyState>) -> Result<(), String> {
    state.stop();
    Ok(())
}

#[tauri::command]
fn pty_status(state: tauri::State<pty::PtyState>) -> pty::PtyStatus {
    state.status()
}

#[tauri::command]
fn opencode_status(state: tauri::State<opencode::OpenCodeState>) -> opencode::OpenCodeStatus {
    state.status()
}

#[tauri::command]
fn opencode_list_sessions(
    state: tauri::State<opencode::OpenCodeState>,
) -> Result<Vec<opencode::OpenCodeSession>, String> {
    state.list_sessions()
}

#[tauri::command]
fn opencode_create_session(
    state: tauri::State<opencode::OpenCodeState>,
    title: String,
) -> Result<opencode::OpenCodeSession, String> {
    state.create_session(&title)
}

#[tauri::command]
fn opencode_update_session_title(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    title: String,
) -> Result<(), String> {
    state.update_session_title(&session_id, &title)
}

#[tauri::command]
fn opencode_session_messages(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
) -> Result<Vec<opencode::OpenCodeChatMessage>, String> {
    state.session_messages(&session_id)
}

#[tauri::command]
fn opencode_pending_permissions(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
) -> Result<Vec<opencode::OpenCodePermission>, String> {
    state.pending_permissions(&session_id)
}

#[tauri::command]
fn opencode_reply_permission(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    request_id: String,
    decision: String,
) -> Result<(), String> {
    state.reply_permission(&session_id, &request_id, &decision)
}

#[tauri::command]
fn opencode_pending_forms(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
) -> Result<Vec<opencode::OpenCodeForm>, String> {
    state.pending_forms(&session_id)
}

#[tauri::command]
fn opencode_list_models(
    state: tauri::State<opencode::OpenCodeState>,
) -> Result<Vec<opencode::OpenCodeModel>, String> {
    state.models()
}

#[tauri::command]
fn opencode_switch_agent(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    agent: String,
) -> Result<(), String> {
    state.switch_agent(&session_id, &agent)
}

#[tauri::command]
fn opencode_switch_model(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    provider_id: String,
    model_id: String,
    variant: Option<String>,
) -> Result<(), String> {
    state.switch_model(&session_id, &provider_id, &model_id, variant.as_deref())
}

#[tauri::command]
fn opencode_run_command(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    name: String,
    text: String,
    skills: Option<Vec<opencode::PromptSkill>>,
) -> Result<(), String> {
    let skills = skills.unwrap_or_default();
    ensure_skills_enabled(&state, &skills)?;
    state.run_command(&session_id, &name, &text, &skills)
}

#[tauri::command]
fn opencode_reply_form(
    state: tauri::State<opencode::OpenCodeState>,
    session_id: String,
    form_id: String,
    answer: serde_json::Value,
) -> Result<(), String> {
    state.reply_form(&session_id, &form_id, &answer)
}

#[tauri::command]
fn load_workspace_state(root: String) -> Result<workspace_state::ProjectWorkspaceState, String> {
    workspace_state::load(&root)
}

#[tauri::command]
fn save_workspace_state(
    root: String,
    state: workspace_state::ProjectWorkspaceState,
) -> Result<(), String> {
    workspace_state::save(&root, &state)
}

#[tauri::command]
fn discover_kit(root: String) -> Result<kit::KitCatalog, String> {
    kit::discover(&root)
}

#[tauri::command]
fn skills_list(root: Option<String>) -> Result<skills::SkillCatalog, String> {
    skills::discover(root.as_deref())
}

#[tauri::command]
fn skills_read(root: Option<String>, path: String) -> Result<skills::SkillDocument, String> {
    skills::read(root.as_deref(), &path)
}

#[tauri::command]
fn skills_validate(root: Option<String>, path: String) -> Result<skills::SkillValidation, String> {
    skills::validate(root.as_deref(), &path)
}

#[tauri::command]
fn skill_load(
    root: Option<String>,
    scope: String,
    id: String,
) -> Result<skill_ops::SkillEditData, String> {
    skill_ops::load(root.as_deref(), &scope, &id)
}

#[tauri::command]
fn skill_inspect(root: Option<String>, path: String) -> Result<skill_ops::SkillEditData, String> {
    skill_ops::inspect(root.as_deref(), &path)
}

#[tauri::command]
fn skill_save(
    root: Option<String>,
    scope: String,
    original_id: Option<String>,
    copy_from_path: Option<String>,
    draft: skill_ops::SkillDraft,
) -> Result<skills::SkillInfo, String> {
    skill_ops::save(
        root.as_deref(),
        &scope,
        original_id.as_deref(),
        copy_from_path.as_deref(),
        &draft,
    )
}

#[tauri::command]
fn skill_delete(
    root: Option<String>,
    scope: String,
    id: String,
    use_trash: bool,
) -> Result<(), String> {
    skill_ops::delete(root.as_deref(), &scope, &id, use_trash)
}

#[tauri::command]
fn skill_audit_list(limit: Option<usize>) -> Result<Vec<skill_audit::SkillAuditEvent>, String> {
    skill_audit::list(limit.unwrap_or(50))
}

#[tauri::command]
fn skill_analyze_import(source: String) -> Result<skill_transfer::SkillImportPreview, String> {
    skill_transfer::analyze(&source)
}

#[tauri::command]
fn skill_import(
    root: Option<String>,
    request: skill_transfer::SkillImportRequest,
) -> Result<skills::SkillInfo, String> {
    skill_transfer::import(root.as_deref(), &request)
}

#[tauri::command]
fn skill_export(
    root: Option<String>,
    path: String,
    destination: String,
    format: String,
) -> Result<skill_transfer::SkillExportResult, String> {
    skill_transfer::export(root.as_deref(), &path, &destination, &format)
}

#[tauri::command]
fn skill_activation_state(
    root: Option<String>,
) -> Result<skill_activation::SkillActivationState, String> {
    skill_activation::state(root.as_deref())
}

#[tauri::command]
fn skill_activation_set(
    root: Option<String>,
    key: String,
    target: String,
    active: bool,
) -> Result<skill_activation::SkillActivationState, String> {
    skill_activation::set(root.as_deref(), &key, &target, active)
}

#[tauri::command]
fn skill_activation_clear_project(
    root: Option<String>,
    key: String,
) -> Result<skill_activation::SkillActivationState, String> {
    skill_activation::clear_project(root.as_deref(), &key)
}

#[tauri::command]
fn open_folder(path: String, show_config: bool) -> Result<OpenedFolder, String> {
    let opened = fs_ops::open_folder(&path, show_config)?;
    let _ = settings::record_recent_project(&opened.root_path, &opened.name);
    Ok(opened)
}

#[tauri::command]
fn list_directory_tree(root: String, show_config: bool) -> Result<Vec<FileTreeNode>, String> {
    fs_ops::list_directory_tree(&root, show_config)
}

#[tauri::command]
fn read_text_file(root: String, rel_path: String) -> Result<String, String> {
    fs_ops::read_text_file(&root, &rel_path)
}

#[tauri::command]
fn write_text_file(root: String, rel_path: String, content: String) -> Result<(), String> {
    fs_ops::write_text_file(&root, &rel_path, &content)
}

#[tauri::command]
fn create_entry(root: String, rel_path: String, is_dir: bool) -> Result<(), String> {
    fs_ops::create_entry(&root, &rel_path, is_dir)
}

#[tauri::command]
fn rename_entry(root: String, old_rel_path: String, new_rel_path: String) -> Result<(), String> {
    fs_ops::rename_entry(&root, &old_rel_path, &new_rel_path)
}

#[tauri::command]
fn delete_entry(root: String, rel_path: String) -> Result<(), String> {
    fs_ops::delete_entry(&root, &rel_path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(MenuContext::default())
        .manage(updater::UpdaterState::default())
        .manage(watcher::WatcherState::default())
        .manage(github::secrets::GitHubSecrets::new())
        .manage(byok::ByokSecrets::new())
        .manage(opencode::OpenCodeState::default())
        .manage(pty::PtyState::default())
        .setup(|app| {
            if migration::migration_enabled() {
                if let Err(error) = migration::migrate_data(app_channel::channel()) {
                    eprintln!("Lukuma data migration failed: {error}");
                }
            }
            let settings = settings::load_settings().unwrap_or_default();
            let state = MenuUiState {
                language: settings.language,
                word_wrap: settings.word_wrap,
                line_numbers: settings.line_numbers,
                ..Default::default()
            };
            let native_menu = menu::build_menu(app.handle(), &state)?;
            app.set_menu(native_menu)?;
            #[cfg(target_os = "macos")]
            menu::install_shortcut_monitor(app.handle());
            Ok(())
        })
        .on_menu_event(menu::handle_menu_event)
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(state) = window.try_state::<opencode::OpenCodeState>() {
                    state.stop();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            migration_status,
            migrate_legacy_data,
            migrate_legacy_keychain,
            save_settings,
            list_recent_projects,
            remove_recent_project,
            refresh_menu,
            export_fountain_pdf,
            export_markdown_docx,
            export_markdown_epub,
            export_folder_pdf,
            search_in_folder,
            updater::check_for_updates,
            updater::install_update,
            updater::restart_app,
            list_templates,
            create_project_from_template,
            welcome_prepare_workspace,
            welcome_read_project_request,
            welcome_cleanup_workspace,
            save_current_as_template,
            open_templates_folder,
            reveal_in_finder,
            read_docx_file,
            convert_fdx_file,
            start_watching,
            stop_watching,
            git_status,
            diff_line_hunks,
            git_engine_status,
            git_init,
            git_diff_file,
            git_restore_file,
            git_head_file,
            git_branch_file,
            git_blame_file,
            git_discard_file,
            git_save_version,
            git_diff_stats,
            git_stage,
            git_unstage,
            git_stage_all,
            git_unstage_all,
            git_commit_staged,
            git_history,
            git_commit_files,
            git_restore_from_commit,
            git_branches,
            git_create_branch,
            git_checkout_branch,
            git_remotes,
            git_add_remote,
            git_fetch,
            git_push,
            git_pull,
            github_set_token,
            github_clear_token,
            github_token_status,
            github_verify_account,
            github_get_repository,
            github_create_repository,
            github_list_branches,
            github_list_pull_requests,
            github_create_pull_request,
            byok_status,
            byok_complete,
            byok_set_key,
            byok_delete_key,
            byok_test_connection,
            opencode_start,
            opencode_stop,
            opencode_send,
            opencode_abort,
            opencode_status,
            opencode_list_sessions,
            opencode_create_session,
            opencode_update_session_title,
            opencode_session_messages,
            opencode_pending_permissions,
            opencode_reply_permission,
            opencode_pending_forms,
            opencode_reply_form,
            opencode_list_models,
            opencode_switch_agent,
            opencode_switch_model,
            opencode_run_command,
            pty_start,
            pty_write,
            pty_resize,
            pty_stop,
            pty_status,
            load_workspace_state,
            save_workspace_state,
            open_folder,
            discover_kit,
            skills_list,
            skills_read,
            skills_validate,
            skill_load,
            skill_inspect,
            skill_save,
            skill_delete,
            skill_audit_list,
            skill_analyze_import,
            skill_import,
            skill_export,
            skill_activation_state,
            skill_activation_set,
            skill_activation_clear_project,
            list_directory_tree,
            read_text_file,
            write_text_file,
            create_entry,
            rename_entry,
            delete_entry,
        ])
        .run(tauri::generate_context!())
        .expect("error while running lukuma-editor");
}

#[cfg(test)]
mod tests {
    use super::reveal_target;
    use std::fs;

    #[test]
    fn resolves_only_existing_paths_inside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_str().unwrap();
        fs::create_dir_all(dir.path().join("notes")).unwrap();
        fs::write(dir.path().join("notes/idea.md"), "# Idea").unwrap();

        assert_eq!(
            reveal_target(root, "notes/idea.md").unwrap(),
            fs::canonicalize(dir.path()).unwrap().join("notes/idea.md")
        );
        assert!(reveal_target(root, "notes/missing.md").is_err());
        assert!(reveal_target(root, "../outside.md").is_err());
        assert!(reveal_target(root, "/etc/passwd").is_err());
    }

    #[test]
    fn reads_docx_files_as_base64_and_rejects_other_extensions() {
        use base64::Engine as _;

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.docx");
        let bytes = b"fake docx bytes";
        fs::write(&path, bytes).unwrap();

        let encoded = super::read_docx_file(path.to_string_lossy().to_string()).unwrap();
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .unwrap(),
            bytes
        );

        let text = dir.path().join("sample.docx.txt");
        fs::write(&text, b"not a docx").unwrap();
        assert!(super::read_docx_file(text.to_string_lossy().to_string()).is_err());
    }
}
