//! Best-effort audit trail for skill lifecycle operations.
//!
//! Entries live in app data, never in the project, and contain only the skill
//! ID, scope, source label, counts and the operation result. Logging never
//! blocks an install, update or uninstall if the log cannot be written.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const AUDIT_FILE: &str = "skill-audit.jsonl";
const MAX_EVENTS: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillAuditEvent {
    pub timestamp: u64,
    pub action: String,
    pub scope: String,
    pub id: String,
    pub source: Option<String>,
    pub files: usize,
    pub bytes: u64,
    pub result: String,
    pub message: Option<String>,
}

impl SkillAuditEvent {
    pub fn success(
        action: &str,
        scope: &str,
        id: &str,
        source: Option<String>,
        files: usize,
        bytes: u64,
    ) -> Self {
        Self {
            timestamp: now_millis(),
            action: action.to_string(),
            scope: scope.to_string(),
            id: id.to_string(),
            source,
            files,
            bytes,
            result: "success".to_string(),
            message: None,
        }
    }
}

#[cfg(not(test))]
pub fn record(event: SkillAuditEvent) -> Result<(), String> {
    record_at(&audit_path()?, event)
}

/// Unit tests exercise the storage helpers directly so lifecycle tests never
/// write into the developer's real application data.
#[cfg(test)]
pub fn record(_event: SkillAuditEvent) -> Result<(), String> {
    Ok(())
}

pub fn list(limit: usize) -> Result<Vec<SkillAuditEvent>, String> {
    list_from(&audit_path()?, limit)
}

fn audit_path() -> Result<PathBuf, String> {
    Ok(crate::settings::config_dir()?.join(AUDIT_FILE))
}

fn record_at(path: &Path, event: SkillAuditEvent) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create the audit folder: {error}"))?;
    }
    let mut events = read_events(path)?;
    events.push(event);
    if events.len() > MAX_EVENTS {
        let excess = events.len() - MAX_EVENTS;
        events.drain(0..excess);
    }
    let raw = events
        .iter()
        .map(serde_json::to_string)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("Could not serialize the skill audit log: {error}"))?
        .join("\n");
    let temp = path.with_extension("jsonl.tmp");
    fs::write(&temp, format!("{raw}\n"))
        .map_err(|error| format!("Could not write the skill audit log: {error}"))?;
    fs::rename(&temp, path).map_err(|error| format!("Could not save the skill audit log: {error}"))
}

fn list_from(path: &Path, limit: usize) -> Result<Vec<SkillAuditEvent>, String> {
    let mut events = read_events(path)?;
    events.reverse();
    events.truncate(limit.min(MAX_EVENTS));
    Ok(events)
}

fn read_events(path: &Path) -> Result<Vec<SkillAuditEvent>, String> {
    let raw = match fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("Could not read the skill audit log: {error}")),
    };
    let mut events = Vec::new();
    for line in raw.lines().filter(|line| !line.trim().is_empty()) {
        if let Ok(event) = serde_json::from_str::<SkillAuditEvent>(line) {
            events.push(event);
        }
    }
    Ok(events)
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn event(id: &str) -> SkillAuditEvent {
        SkillAuditEvent::success(
            "install",
            "project",
            id,
            Some("/tmp/package".to_string()),
            3,
            120,
        )
    }

    #[test]
    fn appends_and_reads_events_newest_first() {
        let directory = tempdir().unwrap();
        let path = directory.path().join(AUDIT_FILE);
        let first = event("review");
        let second = event("voice");
        record_at(&path, first.clone()).unwrap();
        record_at(&path, second.clone()).unwrap();

        let events = list_from(&path, 10).unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].id, "voice");
        assert_eq!(events[1], first);
        assert_eq!(events[0].result, "success");
        assert_eq!(events[0].files, 3);
    }

    #[test]
    fn caps_the_log_to_the_latest_events() {
        let directory = tempdir().unwrap();
        let path = directory.path().join(AUDIT_FILE);
        for index in 0..(MAX_EVENTS + 5) {
            record_at(&path, event(&format!("skill-{index}"))).unwrap();
        }
        let events = list_from(&path, MAX_EVENTS + 20).unwrap();
        assert_eq!(events.len(), MAX_EVENTS);
        assert_eq!(events[0].id, format!("skill-{}", MAX_EVENTS + 4));
        assert_eq!(events[MAX_EVENTS - 1].id, "skill-5".to_string());
    }

    #[test]
    fn ignores_missing_files_and_corrupt_lines() {
        let directory = tempdir().unwrap();
        let path = directory.path().join(AUDIT_FILE);
        assert!(list_from(&path, 10).unwrap().is_empty());
        fs::write(&path, "not json\n").unwrap();
        assert!(list_from(&path, 10).unwrap().is_empty());
    }
}
