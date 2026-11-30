import { SkillInfo } from "../types";
import { SkillScope, uniqueSkillId } from "./skillEditor";
import { isOwnedSkill } from "./skills";

export function importConflict(
  skills: SkillInfo[],
  id: string,
  scope: SkillScope,
): SkillInfo | undefined {
  const normalized = id.trim().toLowerCase();
  if (!normalized) return undefined;
  return skills.find(
    (skill) =>
      skill.scope === scope && skill.id.toLowerCase() === normalized,
  );
}

export function canReplaceConflict(skill: SkillInfo | undefined): boolean {
  return skill ? isOwnedSkill(skill) : false;
}

export function validImportId(id: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id.trim()) && id.trim().length <= 64;
}

export function uniqueImportId(
  base: string,
  skills: SkillInfo[],
  scope: SkillScope,
): string {
  return uniqueSkillId(base, skills, scope);
}

export function formatTransferBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function sourceBaseName(source: string): string {
  const parts = source.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? source;
}
