import { SymbolIndex } from "./index";

/** A symbol already present in the active document, even without a sheet. */
export interface UsedSymbol {
  kind: string;
  name: string;
  aliases?: string[];
}

/**
 * A character, location or other declared entity ready to be offered as chat
 * context. `hasSheet` is false for names used in the document without a bible
 * file; `usedInDocument` marks entities that appear in the active file.
 */
export interface NarrativeEntity {
  /** Stable internal key: `kind:normalizedName`. */
  key: string;
  /** Mention-friendly slug, without the kind. */
  slug: string;
  name: string;
  aliases: string[];
  kind: string;
  sourceId: string | null;
  path: string | null;
  excerpt: string;
  hasSheet: boolean;
  usedInDocument: boolean;
}

export interface NarrativeContextOptions {
  /** Maximum entities kept per kind. Used entities are ranked first. */
  limitPerKind?: number;
}

export const DEFAULT_NARRATIVE_LIMIT = 500;

/**
 * Normalizes a name for matching: case-insensitive, accent-insensitive and
 * whitespace-collapsed. Display names and excerpts keep their original form.
 */
export function normalizeNarrativeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/** Converts a display name into a stable, mention-friendly slug. */
export function narrativeSlug(value: string): string {
  const slug = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug) return slug;
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return `entity-${hash.toString(36)}`;
}

function entityKey(kind: string, name: string): string {
  return `${kind}:${normalizeNarrativeName(name)}`;
}

function mergeAliases(
  name: string,
  current: string[],
  incoming: string[],
): string[] {
  const seen = new Set(current.map((alias) => normalizeNarrativeName(alias)));
  const ownName = normalizeNarrativeName(name);
  const result = [...current];
  for (const alias of incoming) {
    const key = normalizeNarrativeName(alias);
    if (!key || key === ownName || seen.has(key)) continue;
    seen.add(key);
    result.push(alias.trim());
  }
  return result;
}

function compareEntities(left: NarrativeEntity, right: NarrativeEntity): number {
  if (left.usedInDocument !== right.usedInDocument) {
    return Number(right.usedInDocument) - Number(left.usedInDocument);
  }
  if (left.hasSheet !== right.hasSheet) {
    return Number(right.hasSheet) - Number(left.hasSheet);
  }
  return left.name.localeCompare(right.name);
}

function emptyEntity(symbol: UsedSymbol): NarrativeEntity {
  return {
    key: entityKey(symbol.kind, symbol.name),
    slug: narrativeSlug(symbol.name),
    name: symbol.name.trim(),
    aliases: [...(symbol.aliases ?? [])],
    kind: symbol.kind,
    sourceId: null,
    path: null,
    excerpt: "",
    hasSheet: false,
    usedInDocument: true,
  };
}

/**
 * Merges the project symbol index with the symbols used in the active
 * document. Sheets win over bare names; aliases resolve to the canonical
 * sheet. The result is deduplicated by normalized kind + name and sorted with
 * document entities first.
 */
export function buildNarrativeContext(
  index: SymbolIndex,
  used: UsedSymbol[] = [],
  options: NarrativeContextOptions = {},
): NarrativeEntity[] {
  const limit = Math.max(0, options.limitPerKind ?? DEFAULT_NARRATIVE_LIMIT);
  const byKind = new Map<string, Map<string, NarrativeEntity>>();
  const byName = new Map<string, NarrativeEntity>();
  const byAlias = new Map<string, NarrativeEntity>();
  const bySlug = new Map<string, NarrativeEntity>();

  const register = (entity: NarrativeEntity): void => {
    byName.set(entity.key, entity);
    bySlug.set(`${entity.kind}:${entity.slug}`, entity);
    for (const alias of entity.aliases) {
      byAlias.set(entityKey(entity.kind, alias), entity);
      bySlug.set(`${entity.kind}:${narrativeSlug(alias)}`, entity);
    }
  };

  const add = (entity: NarrativeEntity): NarrativeEntity => {
    const kindMap = byKind.get(entity.kind) ?? new Map<string, NarrativeEntity>();
    byKind.set(entity.kind, kindMap);
    const existing = kindMap.get(entity.key);
    if (!existing) {
      const created: NarrativeEntity = {
        ...entity,
        aliases: mergeAliases(entity.name, [], entity.aliases),
      };
      kindMap.set(created.key, created);
      register(created);
      return created;
    }
    existing.aliases = mergeAliases(
      existing.name,
      existing.aliases,
      entity.aliases,
    );
    existing.hasSheet ||= entity.hasSheet;
    existing.usedInDocument ||= entity.usedInDocument;
    if (!existing.path && entity.path) existing.path = entity.path;
    if (!existing.sourceId && entity.sourceId) existing.sourceId = entity.sourceId;
    if (!existing.excerpt && entity.excerpt) existing.excerpt = entity.excerpt;
    register(existing);
    return existing;
  };

  for (const [kind, entries] of index) {
    for (const entry of entries) {
      add({
        key: entityKey(kind, entry.name),
        slug: narrativeSlug(entry.name),
        name: entry.name,
        aliases: [...entry.aliases],
        kind,
        sourceId: entry.sourceId,
        path: entry.path,
        excerpt: entry.excerpt,
        hasSheet: true,
        usedInDocument: false,
      });
    }
  }

  for (const symbol of used) {
    const name = symbol.name.trim();
    if (!name) continue;
    const key = entityKey(symbol.kind, name);
    const existing =
      byName.get(key) ??
      byAlias.get(key) ??
      bySlug.get(`${symbol.kind}:${narrativeSlug(name)}`);
    if (existing) {
      existing.usedInDocument = true;
      existing.aliases = mergeAliases(
        existing.name,
        existing.aliases,
        symbol.aliases ?? [],
      );
      register(existing);
      continue;
    }
    add(emptyEntity({ ...symbol, name }));
  }

  const result: NarrativeEntity[] = [];
  for (const kindMap of byKind.values()) {
    const entities = [...kindMap.values()]
      .sort(compareEntities)
      .slice(0, limit)
      .map((entity) => ({ ...entity, aliases: [...entity.aliases] }));
    result.push(...entities);
  }
  return result.sort(
    (left, right) =>
      left.kind.localeCompare(right.kind) || compareEntities(left, right),
  );
}

/**
 * Small LRU cache keyed by project root, symbol revision, active document and
 * content fingerprint. `invalidate` clears every entry when symbols change.
 */
export class NarrativeContextCache {
  private entries = new Map<string, NarrativeEntity[]>();

  constructor(private readonly limit = 4) {}

  get(key: string, build: () => NarrativeEntity[]): NarrativeEntity[] {
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
      return cached;
    }
    const entities = build();
    this.entries.set(key, entities);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return entities;
  }

  invalidate(): void {
    this.entries.clear();
  }
}
