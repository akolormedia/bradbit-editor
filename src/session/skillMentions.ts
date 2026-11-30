import { t } from "../i18n";
import {
  ChatSkill,
  ChatSkillRef,
  Language,
  PromptSkillAttachment,
} from "../types";

export interface SkillMention {
  skill: ChatSkill;
  start: number;
  end: number;
  /** The exact `@skill-id` text, without trailing punctuation. */
  text: string;
}

const MENTION_PATTERN = /(^|\s)@([^\s@]+)/g;
const TRAILING_PUNCTUATION = /[.,;!?]+$/;

/**
 * Filters the skills offered by the composer. IDs, localized names, aliases
 * and descriptions are searchable; active skills rank before inactive ones.
 */
export function filterChatSkills(
  skills: ChatSkill[],
  query: string,
  limit = 6,
): ChatSkill[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return skills.slice(0, Math.max(0, limit));
  const scored: Array<{ skill: ChatSkill; score: number }> = [];
  for (const skill of skills) {
    const id = skill.id.toLowerCase();
    const name = skill.name.toLowerCase();
    const description = skill.description.toLowerCase();
    const aliases = skill.aliases.map((alias) => alias.toLowerCase());
    let score: number | null = null;
    if (needle.length === 0) score = 0;
    else if (id === needle || name === needle) score = 0;
    else if (
      id.startsWith(needle) ||
      name.startsWith(needle) ||
      aliases.some((alias) => alias.startsWith(needle))
    ) {
      score = 1;
    } else if (
      id.includes(needle) ||
      name.includes(needle) ||
      aliases.some((alias) => alias.includes(needle))
    ) {
      score = 2;
    } else if (description.includes(needle)) {
      score = 3;
    }
    if (score !== null) scored.push({ skill, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      Number(b.skill.active) - Number(a.skill.active) ||
      a.skill.id.length - b.skill.id.length ||
      a.skill.id.localeCompare(b.skill.id),
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.skill);
}

/**
 * Finds every `@skill-id` mention whose ID matches an available skill. A token
 * that is not a skill is left alone, so `@notes.md` keeps working as a file.
 */
export function skillMentions(
  text: string,
  skills: ChatSkill[],
): SkillMention[] {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const found: SkillMention[] = [];
  const seen = new Set<string>();
  MENTION_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const raw = match[2] ?? "";
    let id = raw;
    let skill = byId.get(id);
    while (!skill && TRAILING_PUNCTUATION.test(id)) {
      id = id.replace(TRAILING_PUNCTUATION, "");
      skill = byId.get(id);
    }
    if (!skill || seen.has(skill.id)) continue;
    seen.add(skill.id);
    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    found.push({
      skill,
      start,
      end: start + 1 + skill.id.length,
      text: `@${skill.id}`,
    });
  }
  return found;
}

export function disabledSkillMentions(
  text: string,
  skills: ChatSkill[],
): SkillMention[] {
  return skillMentions(text, skills).filter((mention) => !mention.skill.active);
}

export function promptSkillAttachments(
  text: string,
  skills: ChatSkill[],
): PromptSkillAttachment[] {
  return skillMentions(text, skills).map((mention) => ({
    id: mention.skill.id,
    name: mention.skill.name,
    text: mention.text,
    mention: {
      start: mention.start,
      end: mention.end,
      text: mention.text,
    },
  }));
}

export function skillRefsFromAttachments(
  attachments: PromptSkillAttachment[],
): ChatSkillRef[] {
  return attachments.map((attachment) => ({
    id: attachment.id,
    name: attachment.name,
  }));
}

/**
 * Turns a runtime skill error into a writer-facing message. Unknown errors are
 * returned untouched so provider and transport failures stay visible.
 */
export function localizedSkillError(
  message: string,
  language: Language,
): string {
  const notFound = /Skill not found:\s*([^\s"']+)/i.exec(message);
  if (notFound) {
    return t(language, "chatSkillNotFound", { name: notFound[1] });
  }
  const disabled = /Skill is disabled:\s*([^\s"']+)/i.exec(message);
  if (disabled) {
    return t(language, "chatSkillDisabled", { name: disabled[1] });
  }
  return message;
}

/** Extracts the instructions from the `<skill_content>` tool payload. */
export function skillContentBody(output: string): string {
  const match = /<skill_content[^>]*>([\s\S]*?)<\/skill_content>/i.exec(output);
  return match?.[1]?.trim() ?? "";
}
