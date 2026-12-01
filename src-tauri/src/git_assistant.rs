//! General Git assistant for every Bradbit project.
//!
//! Git is not part of any kit: the editor installs a general `git-versioning`
//! skill and runtime commands (`save-version`, `history`, `git-guide` and
//! `branch`) in the app support directory, then exposes them to every project
//! through `OPENCODE_CONFIG_CONTENT`.

use std::fs;
use std::path::{Path, PathBuf};

const SKILL_NAME: &str = "git-versioning";

pub fn skill_text() -> &'static str {
    r#"---
name: git-versioning
description: Use this skill to guide the author through safe Git versioning, parallel drafts, merges, sync and pull requests, with explicit approval before every change.
i18n:
  es:
    name: Versionado con Git
    description: Guía al autor por versiones, borradores paralelos, merges, sincronización y pull requests con Git, pidiendo aprobación antes de cada cambio.
---

# Guided Git

## Goal
Help the author use Git coherently without exposing raw Git output or
changing anything without permission. Use writer language first and explain a
technical term only when it is needed.

## How to speak
- "Save a version" instead of "commit".
- "Parallel draft" instead of "branch".
- "Combine drafts" instead of "merge".
- "Publish to GitHub" instead of "push and open a PR".
- Keep advice short: one diagnosis and one recommended next step.

## Orientation before advising
1. Check that the project is a Git repository. If it is not, explain the
   benefit and offer to initialize it with approval; never do it silently.
2. Inspect `git status --short`, the current branch, branches, recent history,
   remotes and upstream state. Use `git log --oneline --decorate -10` for a
   compact view.
3. Summarize in 2-4 lines: what changed, where the author is working, and
   whether the draft is ahead or behind.
4. Recommend one next step. Do not present a long menu unless the author asks.

If the `git` command is unavailable, guide the author through the app's
Versions panel instead of asking them to install developer tools.

## When to save a version
Suggest a version when there is a coherent unit of work: a finished scene,
chapter or outline, a reviewed change, or a safe point before a risky rewrite.
Do not suggest a version for every tiny edit or for a knowingly broken state.

Before saving:
1. Inspect the diff and the list of files.
2. Exclude secrets, credentials, `.env` files, generated `exports/` and large
   binaries unless the author explicitly approved them.
3. Explain the change in 2-4 lines.
4. Propose a version name and commit message in the author's language.
5. Ask: "¿Guardo esta versión?" / "Should I save this version?"

After explicit approval, stage only the approved paths, commit with the
approved message, and show the short hash and a one-line summary.

## When to create a parallel draft
Recommend a parallel draft when:
- the author wants an alternate scene, ending or structure;
- the change is a risky rewrite that may be discarded;
- someone else will review the work;
- a large feature should stay isolated from the main draft.

Small solo edits can stay on the current branch. Before creating one, explain
the difference from the current draft and propose a descriptive name, such as
`draft/scene-12-alternate`, `experiment/third-act` or `review/continuity-ana`.
Never create or switch branches without explicit approval.

## Combining drafts
Before a merge:
1. Confirm the draft's purpose is complete.
2. Summarize its commits and the target branch.
3. Ensure the working tree is safe and there are no unresolved conflicts.
4. Ask for approval.

Merge into the agreed target, usually `main`. If there are conflicts, stop:
explain which files conflict in human language and propose a resolution. Never
resolve a conflict by discarding the author's work. After merging, confirm the
result and ask before deleting the old draft.

## Team work and pull requests
When the project has a remote and the author works with other people:
- Push the parallel draft only after approval.
- Open a pull request from the draft into `main` through the app's GitHub
  panel, with a short description of what changed and what should be reviewed.
- Wait for review and approval before merging someone else's work.
- Keep the draft up to date with `main` using a safe pull or merge; never force
  push or rewrite shared history.

If there is no remote, explain the local parallel-draft and merge workflow
instead.

## Sync and conflicts
Ask before pulling, pushing or changing remotes. Before syncing, summarize what
will move. If a pull or merge conflicts, stop and list the affected files.
Never use `reset --hard`, `checkout --`, `clean -fd` or any command that
discards local changes.

## Never
- Never commit, stage, branch, merge, push or delete a branch without explicit
  approval.
- Never force push, rewrite history, amend or reset published commits.
- Never include secrets, tokens, keys, `.env` files or generated `exports/`.
- Never use `git add -A` unless the author explicitly approved every change in
  the working tree.
"#
}

fn skill_dir() -> Result<PathBuf, String> {
    Ok(crate::settings::config_dir()?.join("skills"))
}

fn skill_path_in(dir: &Path) -> PathBuf {
    dir.join(SKILL_NAME).join("SKILL.md")
}

fn write_skill_to(dir: &Path) -> Result<(), String> {
    let path = skill_path_in(dir);
    let content = skill_text();
    if fs::read_to_string(&path).ok().as_deref() == Some(content) {
        return Ok(());
    }
    let parent = path
        .parent()
        .ok_or_else(|| "Could not resolve the Git skill folder".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create the Git skill folder: {error}"))?;
    fs::write(&path, content).map_err(|error| format!("Could not write the Git skill: {error}"))
}

/// Installs the general skill and returns the skills root directory.
pub fn write_skill() -> Result<PathBuf, String> {
    let dir = skill_dir()?;
    write_skill_to(&dir)?;
    Ok(dir)
}

/// Inline runtime commands shared by every project.
pub fn commands() -> serde_json::Value {
    serde_json::json!({
        "save-version": {
            "description": "Saves the current project state as a Git version after the user approves it.",
            "template": "Use the git-versioning skill. Inspect the working tree, summarize the changes in human language, propose a version name and a commit message, and wait for explicit approval before committing. Never commit secrets, generated exports or unrelated files."
        },
        "history": {
            "description": "Summarizes the recent saved versions of the project.",
            "template": "Use the git-versioning skill to read `git log --oneline --decorate -10` and summarize the recent versions in human language. Do not change files or create commits."
        },
        "git-guide": {
            "description": "Reviews the Git state and recommends the next safe versioning step.",
            "template": "Use the git-versioning skill. Inspect `git status --short`, the current branch, local branches, `git log --oneline --decorate -10`, remotes and upstream state. Summarize the situation in the author's language and recommend one safe next step: save a version, create a parallel draft, sync, combine drafts or publish to GitHub. Do not change files, branches, remotes or commits."
        },
        "branch": {
            "description": "Proposes a safe parallel draft and creates it only after approval.",
            "template": "Use the git-versioning skill. Inspect the working tree and branches. Explain whether a parallel draft is useful, propose one descriptive branch name and the base branch, and wait for explicit approval. Never create or switch branches before approval. If approved, create and switch safely without discarding local changes, then confirm."
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn skill_requires_approval_and_covers_the_whole_workflow() {
        let skill = skill_text();
        assert!(skill.contains("explicit approval"));
        assert!(skill.contains("git status --short"));
        assert!(skill.contains("parallel draft"));
        assert!(skill.contains("pull request"));
        assert!(skill.contains("conflict"));
        assert!(skill.contains("force push"));
        assert!(skill.contains("reset --hard"));
        assert!(skill.contains("exports/"));
    }

    #[test]
    fn commands_expose_the_guided_git_workflow() {
        let commands = commands();
        for id in ["save-version", "history", "git-guide", "branch"] {
            assert!(commands[id]["template"]
                .as_str()
                .unwrap()
                .contains("git-versioning"));
        }
        assert!(commands["history"]["template"]
            .as_str()
            .unwrap()
            .contains("git log"));
        assert!(commands["git-guide"]["template"]
            .as_str()
            .unwrap()
            .contains("recommend one safe next step"));
        assert!(commands["branch"]["template"]
            .as_str()
            .unwrap()
            .contains("Never create or switch branches before approval"));
    }

    #[test]
    fn writes_the_skill_and_is_idempotent() {
        let dir = tempdir().unwrap();
        write_skill_to(dir.path()).unwrap();
        let path = skill_path_in(dir.path());
        assert_eq!(fs::read_to_string(&path).unwrap(), skill_text());
        write_skill_to(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), skill_text());
    }
}
