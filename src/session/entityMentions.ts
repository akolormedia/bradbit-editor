import {
  NarrativeEntity,
  narrativeSlug,
  normalizeNarrativeName,
} from "../symbols/context";
import { ChatEntityRef, ChatSkill } from "../types";

export interface EntityMention {
  entity: NarrativeEntity;
  start: number;
  end: number;
  /** The exact mention text, without trailing punctuation. */
  text: string;
}

const MENTION_PATTERN = /(^|\s)@([^\s@]+)/g;
const TRAILING_PUNCTUATION = /[.,;!?]+$/;

/** Keep the composer, the message chips and the prompt attachment in sync. */
export const MAX_ENTITY_REFS = 3;

function kindRank(kind: string): number {
  if (kind === "character") return 0;
  if (kind === "location") return 1;
  return 2;
}

function compareCandidates(left: NarrativeEntity, right: NarrativeEntity): number {
  return (
    kindRank(left.kind) - kindRank(right.kind) ||
    Number(right.usedInDocument) - Number(left.usedInDocument) ||
    Number(right.hasSheet) - Number(left.hasSheet) ||
    left.name.localeCompare(right.name)
  );
}

/**
 * Filters the narrative entities offered by the composer. Names, aliases,
 * slugs and `kind/slug` tokens are searchable; document entities rank first.
 */
export function filterNarrativeEntities(
  entities: NarrativeEntity[],
  query: string,
  limit = 8,
): NarrativeEntity[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return entities.slice(0, Math.max(0, limit));
  const scored: Array<{ entity: NarrativeEntity; score: number }> = [];
  for (const entity of entities) {
    const slug = entity.slug.toLowerCase();
    const name = normalizeNarrativeName(entity.name);
    const aliases = entity.aliases.map((alias) => normalizeNarrativeName(alias));
    const aliasSlugs = entity.aliases.map((alias) =>
      narrativeSlug(alias).toLowerCase(),
    );
    const qualified = `${entity.kind.toLowerCase()}/${slug}`;
    let score: number | null = null;
    if (
      slug === needle ||
      name === needle ||
      aliases.includes(needle) ||
      aliasSlugs.includes(needle) ||
      qualified === needle
    ) {
      score = 0;
    } else if (
      slug.startsWith(needle) ||
      name.startsWith(needle) ||
      aliases.some((alias) => alias.startsWith(needle)) ||
      aliasSlugs.some((alias) => alias.startsWith(needle)) ||
      qualified.startsWith(needle)
    ) {
      score = 1;
    } else if (
      slug.includes(needle) ||
      name.includes(needle) ||
      aliases.some((alias) => alias.includes(needle)) ||
      aliasSlugs.some((alias) => alias.includes(needle)) ||
      qualified.includes(needle)
    ) {
      score = 2;
    } else if (entity.kind.toLowerCase().includes(needle)) {
      score = 3;
    }
    if (score !== null) scored.push({ entity, score });
  }
  scored.sort(
    (left, right) =>
      left.score - right.score ||
      Number(right.entity.usedInDocument) -
        Number(left.entity.usedInDocument) ||
      Number(right.entity.hasSheet) - Number(left.entity.hasSheet) ||
      left.entity.name.localeCompare(right.entity.name),
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.entity);
}

/**
 * Returns the canonical token inserted by the composer. A plain slug is enough
 * when it is unique; a `kind/slug` prefix disambiguates entity kinds and skill
 * IDs that would otherwise win the hand-written resolution.
 */
export function entityMentionToken(
  entity: NarrativeEntity,
  entities: NarrativeEntity[],
  skills: ChatSkill[] = [],
): string {
  const sameSlug = entities.filter((candidate) => candidate.slug === entity.slug);
  const skillCollision = skills.some(
    (skill) => skill.id.toLowerCase() === entity.slug.toLowerCase(),
  );
  if (sameSlug.length <= 1 && !skillCollision) return entity.slug;
  return `${entity.kind}/${entity.slug}`;
}

/**
 * Resolves a mention token with deterministic priority: skills win over
 * entities, exact names win over aliases, and characters win over locations
 * when two entities share a slug.
 */
export function resolveEntityToken(
  token: string,
  entities: NarrativeEntity[],
  skills: ChatSkill[] = [],
): NarrativeEntity | null {
  let id = token;
  while (TRAILING_PUNCTUATION.test(id)) {
    id = id.replace(TRAILING_PUNCTUATION, "");
  }
  if (!id) return null;
  if (skills.some((skill) => skill.id === id)) return null;

  const slash = id.indexOf("/");
  if (slash > 0) {
    const kind = id.slice(0, slash).toLowerCase();
    const slug = id.slice(slash + 1).toLowerCase();
    return (
      entities.find(
        (entity) =>
          entity.kind.toLowerCase() === kind &&
          entity.slug.toLowerCase() === slug,
      ) ?? null
    );
  }

  const normalized = normalizeNarrativeName(id);
  const slug = id.toLowerCase();
  const candidates = entities.filter(
    (entity) =>
      entity.slug.toLowerCase() === slug ||
      normalizeNarrativeName(entity.name) === normalized ||
      entity.aliases.some(
        (alias) =>
          normalizeNarrativeName(alias) === normalized ||
          narrativeSlug(alias).toLowerCase() === slug,
      ),
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort(compareCandidates)[0];
}

/** Finds every `@entity` mention that resolves to a narrative entity. */
export function entityMentions(
  text: string,
  entities: NarrativeEntity[],
  skills: ChatSkill[] = [],
): EntityMention[] {
  const found: EntityMention[] = [];
  const seen = new Set<string>();
  MENTION_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const raw = match[2] ?? "";
    let token = raw;
    while (TRAILING_PUNCTUATION.test(token)) {
      token = token.replace(TRAILING_PUNCTUATION, "");
    }
    if (!token) continue;
    const entity = resolveEntityToken(token, entities, skills);
    if (!entity || seen.has(entity.key)) continue;
    seen.add(entity.key);
    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    found.push({
      entity,
      start,
      end: start + 1 + token.length,
      text: `@${token}`,
    });
  }
  return found;
}

/** Builds the lightweight entity references stored in the user message. */
export function promptEntityRefs(
  text: string,
  entities: NarrativeEntity[],
  skills: ChatSkill[] = [],
): ChatEntityRef[] {
  return entityMentions(text, entities, skills)
    .slice(0, MAX_ENTITY_REFS)
    .map((mention) => ({
      key: mention.entity.key,
      slug: mention.entity.slug,
      name: mention.entity.name,
      kind: mention.entity.kind,
      path: mention.entity.path,
      sourceId: mention.entity.sourceId,
      hasSheet: mention.entity.hasSheet,
      aliases: [...mention.entity.aliases],
      excerpt: mention.entity.excerpt,
    }));
}
