//! End-to-end audit log contract for the skill lifecycle.

use bradbit_editor_lib::{skill_ops, skill_transfer};
use serde_json::Value;
use std::fs;
use tempfile::tempdir;

#[test]
fn install_and_uninstall_are_written_to_the_audit_log() {
    let config = tempdir().unwrap();
    std::env::set_var("BRADBIT_CONFIG_DIR", config.path());
    let project = tempdir().unwrap();
    fs::create_dir_all(project.path().join(".bradbit/skills")).unwrap();
    let source = tempdir().unwrap();
    fs::create_dir_all(source.path().join("review/references")).unwrap();
    fs::write(
        source.path().join("review/SKILL.md"),
        "---\nname: Review\ndescription: Review a draft\n---\n\nBody\n",
    )
    .unwrap();
    fs::write(
        source.path().join("review/references/checklist.md"),
        "Check\n",
    )
    .unwrap();

    let project_root = project.path().to_string_lossy().to_string();
    let request = skill_transfer::SkillImportRequest {
        source: source.path().join("review").to_string_lossy().to_string(),
        scope: "project".to_string(),
        id: "review".to_string(),
        strategy: "skip".to_string(),
    };
    skill_transfer::import(Some(&project_root), &request).unwrap();
    skill_ops::delete(Some(&project_root), "project", "review", false).unwrap();

    let raw = fs::read_to_string(config.path().join("skill-audit.jsonl")).unwrap();
    let events = raw
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["action"], "install");
    assert_eq!(events[0]["id"], "review");
    assert_eq!(events[0]["scope"], "project");
    assert_eq!(events[0]["files"], 2);
    assert_eq!(events[0]["result"], "success");
    assert_eq!(events[1]["action"], "uninstall");
    assert_eq!(events[1]["id"], "review");
    assert_eq!(events[1]["files"], 2);
}
