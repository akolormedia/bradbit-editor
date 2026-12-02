import { extractSymbolExcerpt } from "../symbols";
import {
  narrativeSlug,
  normalizeNarrativeName,
} from "../symbols/context";
import { ChatEntityRef } from "../types";

export const CONTEXT_ENTITY_LIMIT = 2_000;
export const CONTEXT_ENTITY_MAX = 3;
export const CONTEXT_TOTAL_LIMIT = 8_000;
export const CONTEXT_START = "[BRADBIT_NARRATIVE_CONTEXT]";
export const CONTEXT_END = "[/BRADBIT_NARRATIVE_CONTEXT]";

export interface ContextOccurrence {
  line: number;
  text: string;
}

export interface ContextEntitySource {
  entity: ChatEntityRef;
  /** Full sheet content when the entity has one. */
  sheetText?: string | null;
  /** Lines from the active document when there is no sheet. */
  occurrences?: ContextOccurrence[];
}

export interface PromptContext {
  text: string;
  entities: ChatEntityRef[];
}

export interface PromptContextOptions {
  entityLimit?: number;
  maxEntities?: number;
  totalLimit?: number;
}

function kindLabel(kind: string): string {
  if (kind === "character") return "Character";
  if (kind === "location") return "Location";
  return "Entity";
}

function splitSheet(text: string): { frontmatter: string; body: string } {
  const normalized = text.replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---")) {
    return { frontmatter: "", body: normalized.trim() };
  }
  const end = normalized.indexOf("\n---", 3);
  if (end < 0) {
    return { frontmatter: "", body: normalized.trim() };
  }
  return {
    frontmatter: normalized.slice(0, end + 4).trim(),
    body: normalized.slice(end + 4).trim(),
  };
}

function truncate(value: string, limit: number): string {
  if (limit <= 0) return "";
  if (value.length <= limit) return value;
  const cut = value.lastIndexOf("\n", limit - 1);
  const space = value.lastIndexOf(" ", limit - 1);
  const breakpoint = Math.max(cut, space);
  const end =
    breakpoint > Math.floor(limit * 0.6) ? breakpoint : limit - 1;
  return `${value.slice(0, end).trimEnd()}…`;
}

function entitySection(
  source: ContextEntitySource,
  limit: number,
): string {
  const entity = source.entity;
  const parts = [
    `## ${kindLabel(entity.kind)}: ${entity.name}`,
    entity.path ? `Path: ${entity.path}` : "Path: (no sheet)",
  ];

  if (source.sheetText) {
    const { frontmatter, body } = splitSheet(source.sheetText);
    if (frontmatter) parts.push(`Frontmatter:\n${frontmatter}`);
    const excerpt = extractSymbolExcerpt(body, limit);
    if (excerpt) parts.push(`Excerpt:\n${excerpt}`);
  } else if (source.occurrences && source.occurrences.length > 0) {
    parts.push("Appearances in the active document:");
    parts.push(
      source.occurrences
        .map((occurrence) => `L${occurrence.line}: ${occurrence.text}`)
        .join("\n"),
    );
  } else if (entity.excerpt) {
    parts.push(`Excerpt:\n${entity.excerpt}`);
  } else {
    parts.push("No sheet or document appearances found.");
  }

  return truncate(parts.join("\n"), limit);
}

/**
 * Builds a delimited prompt block with the selected entities. It deduplicates
 * by key, keeps at most three entities, caps each section at 2,000 characters
 * and caps the whole block at 8,000 characters.
 */
export function buildPromptContext(
  sources: ContextEntitySource[],
  options: PromptContextOptions = {},
): PromptContext {
  const entityLimit = Math.max(0, options.entityLimit ?? CONTEXT_ENTITY_LIMIT);
  const maxEntities = Math.max(0, options.maxEntities ?? CONTEXT_ENTITY_MAX);
  const totalLimit = Math.max(0, options.totalLimit ?? CONTEXT_TOTAL_LIMIT);
  const selected: ContextEntitySource[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    if (!source.entity.key || seen.has(source.entity.key)) continue;
    seen.add(source.entity.key);
    selected.push(source);
    if (selected.length >= maxEntities) break;
  }
  if (selected.length === 0) return { text: "", entities: [] };

  const sections = selected.map((source) => entitySection(source, entityLimit));
  const body = sections
    .join("\n\n")
    .replaceAll(CONTEXT_START, "[...]")
    .replaceAll(CONTEXT_END, "[...]");
  const tagsLength = CONTEXT_START.length + CONTEXT_END.length + 2;
  if (totalLimit <= tagsLength) return { text: "", entities: [] };
  const available = totalLimit - tagsLength;
  const text = `${CONTEXT_START}\n${truncate(body, available)}\n${CONTEXT_END}`;
  return { text, entities: selected.map((source) => source.entity) };
}

/** Adds the context block after the user text without duplicating whitespace. */
export function appendPromptContext(text: string, context: string): string {
  if (!context) return text;
  const trimmed = text.replace(/\s+$/, "");
  return trimmed.length > 0 ? `${trimmed}\n\n${context}` : context;
}

/** Removes the raw context block when a session is rebuilt from history. */
export function stripPromptContext(text: string): string {
  const pattern = new RegExp(
    `\\n*${escapeRegExp(CONTEXT_START)}[\\s\\S]*?${escapeRegExp(
      CONTEXT_END,
    )}\\s*`,
    "g",
  );
  return text.replace(pattern, "").trim();
}

const KIND_BY_LABEL: Record<string, string> = {
  Character: "character",
  Location: "location",
  Entity: "entity",
};

/**
 * Rebuilds the entity chips when a session is loaded from OpenCode history.
 * The block is stripped from the visible text, so the section headers and
 * paths are the only stable source for the message references.
 */
export function entityRefsFromPromptContext(text: string): ChatEntityRef[] {
  const pattern = new RegExp(
    `${escapeRegExp(CONTEXT_START)}([\\s\\S]*?)${escapeRegExp(CONTEXT_END)}`,
  );
  const match = pattern.exec(text);
  if (!match) return [];
  const refs: ChatEntityRef[] = [];
  for (const section of match[1].trim().split(/\r?\n\r?\n(?=## )/)) {
    const lines = section.split(/\r?\n/);
    const heading = /^## (Character|Location|Entity): (.+)$/.exec(
      lines[0]?.trim() ?? "",
    );
    if (!heading) continue;
    const name = heading[2].trim();
    if (!name) continue;
    const kind = KIND_BY_LABEL[heading[1]] ?? "entity";
    const path = /^Path: (.+)$/.exec(lines[1]?.trim() ?? "")?.[1]?.trim() ?? "";
    refs.push({
      key: `${kind}:${normalizeNarrativeName(name)}`,
      slug: narrativeSlug(name),
      name,
      kind,
      path: path && path !== "(no sheet)" ? path : null,
      sourceId: null,
      hasSheet: Boolean(path && path !== "(no sheet)"),
      aliases: [],
      excerpt: "",
    });
  }
  return refs;
}

/** Rejects absolute paths and traversal; project sheets are relative paths. */
export function isSafeContextPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    return false;
  }
  return normalized
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** Finds up to `limit` lines where the entity name or an alias appears. */
export function extractEntityOccurrences(
  content: string,
  entity: Pick<ChatEntityRef, "name" | "aliases">,
  limit = 8,
): ContextOccurrence[] {
  const names = [entity.name, ...(entity.aliases ?? [])]
    .map((name) => normalizeNarrativeName(name))
    .filter(Boolean);
  if (names.length === 0 || limit <= 0) return [];
  const pattern = new RegExp(
    `(^|[^\\p{L}\\p{N}])(${names
      .map((name) => escapeRegExp(name))
      .join("|")})(?=$|[^\\p{L}\\p{N}])`,
    "u",
  );
  const found: ContextOccurrence[] = [];
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    if (found.length >= limit) break;
    const line = lines[index];
    if (pattern.test(normalizeNarrativeName(line))) {
      found.push({ line: index + 1, text: line.trim() });
    }
  }
  return found;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
