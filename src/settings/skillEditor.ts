import {
  Language,
  SkillDraft,
  SkillEditData,
  SkillFileDraft,
  SkillFileEdit,
  SkillInfo,
  SkillLocalized,
} from "../types";
import { TranslationKey } from "../i18n";

export type SkillEditorMode = "create" | "edit" | "duplicate";
export type SkillScope = "global" | "project";

export interface SkillSaveRequest {
  scope: SkillScope;
  originalId: string | null;
  copyFromPath: string | null;
  draft: SkillDraft;
}

export interface SkillEditorFile {
  path: string;
  content: string;
  originalContent: string | null;
  editable: boolean;
  size: number;
  error: string | null;
}

export function emptySkillDraft(): SkillDraft {
  return {
    id: "",
    name: "",
    description: "",
    aliases: [],
    autoinvoke: true,
    disableModelInvocation: false,
    i18n: {},
    body: "",
    files: [],
    removedFiles: [],
  };
}

export function cloneI18n(
  value: Record<string, SkillLocalized>,
): Record<string, SkillLocalized> {
  const copy: Record<string, SkillLocalized> = {};
  for (const [language, localized] of Object.entries(value)) {
    copy[language] = {
      name: localized.name,
      description: localized.description,
      aliases: [...localized.aliases],
    };
  }
  return copy;
}

export function editorFilesFrom(data: SkillEditData): SkillEditorFile[] {
  return data.files.map((file) => ({
    path: file.path,
    content: file.content ?? "",
    originalContent: file.content,
    editable: file.editable,
    size: file.size,
    error: file.error,
  }));
}

export function draftFromEditData(data: SkillEditData): SkillDraft {
  return {
    id: data.info.id,
    name: data.info.name,
    description: data.info.description,
    aliases: [...data.info.aliases],
    autoinvoke: data.info.disableModelInvocation ? false : data.info.autoinvoke,
    disableModelInvocation: data.info.disableModelInvocation,
    i18n: cloneI18n(data.info.i18n),
    body: data.body,
    files: data.files
      .filter(
        (file): file is SkillFileEdit & { content: string } =>
          file.editable && file.content !== null,
      )
      .map((file) => ({ path: file.path, content: file.content })),
    removedFiles: [],
  };
}

export function duplicateDraftFrom(
  data: SkillEditData,
  skills: SkillInfo[],
  scope: SkillScope,
  language: Language,
): SkillDraft {
  const draft = draftFromEditData(data);
  const suffix = language === "es" ? " (copia)" : " (copy)";
  draft.id = uniqueSkillId(`${data.info.id}-copy`, skills, scope);
  draft.name = `${draft.name}${suffix}`;
  const spanish = draft.i18n.es;
  if (spanish?.name) {
    draft.i18n.es = { ...spanish, name: `${spanish.name}${suffix}` };
  }
  return draft;
}

export function slugifySkillId(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/g, "");
}

export function uniqueSkillId(
  base: string,
  skills: SkillInfo[],
  scope: SkillScope,
): string {
  const used = new Set(
    skills
      .filter((skill) => skill.scope === scope)
      .map((skill) => skill.id.toLowerCase()),
  );
  const cleanBase = base
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/g, "");
  let candidate = cleanBase || "skill-copy";
  if (!used.has(candidate)) return candidate;
  let counter = 2;
  while (counter < 1000) {
    const suffix = `-${counter}`;
    const trimmed = candidate.slice(0, 64 - suffix.length).replace(/-$/g, "");
    const next = `${trimmed}${suffix}`;
    if (!used.has(next)) return next;
    counter += 1;
  }
  return `skill-copy-${Date.now()}`;
}

export function validateDraftBasics(draft: SkillDraft): TranslationKey | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.id) || draft.id.length > 64) {
    return "settingsSkillEditorErrorId";
  }
  if (!draft.name.trim()) {
    return "settingsSkillEditorErrorName";
  }
  if (!draft.description.trim()) {
    return "settingsSkillEditorErrorDescription";
  }
  return null;
}

/**
 * Mirrors the backend's support-path rules closely enough to fail fast in the
 * form. The backend remains the source of truth and reports the final error.
 */
export function validateSupportFilePath(
  value: string,
  existing: Iterable<string>,
): TranslationKey | null {
  const path = value.trim();
  if (!path || path.length > 512) {
    return "settingsSkillEditorFileError";
  }
  if (path.includes("\\") || path.startsWith("/") || path.startsWith("~")) {
    return "settingsSkillEditorFileError";
  }
  const parts = path.split("/").filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.length > 6) {
    return "settingsSkillEditorFileError";
  }
  for (const part of parts) {
    if (
      part === ".." ||
      part.startsWith(".") ||
      part.toLowerCase() === "node_modules" ||
      part.toLowerCase() === "skill.md" ||
      part.toLowerCase().startsWith(".bradbit-skill-")
    ) {
      return "settingsSkillEditorFileError";
    }
  }
  const clean = parts.join("/");
  if (
    [...existing].some(
      (item) => item.toLowerCase() === clean.toLowerCase(),
    )
  ) {
    return "settingsSkillEditorFileExists";
  }
  return null;
}

export function supportFileDrafts(
  files: SkillEditorFile[],
): SkillFileDraft[] {
  return files
    .filter(
      (file) =>
        file.editable &&
        (file.originalContent === null || file.content !== file.originalContent),
    )
    .map((file) => ({
      path: file.path,
      content: file.content,
    }));
}

export function buildSkillDraft(
  draft: SkillDraft,
  files: SkillEditorFile[],
  removedFiles: Iterable<string>,
): SkillDraft {
  const removed = new Set(removedFiles);
  return {
    ...draft,
    files: supportFileDrafts(files).filter((file) => !removed.has(file.path)),
    removedFiles: [...removed],
  };
}
