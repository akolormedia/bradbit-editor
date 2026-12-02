import { describe, expect, it } from "vitest";
import { ChatEntityRef } from "../types";
import {
  appendPromptContext,
  buildPromptContext,
  CONTEXT_END,
  CONTEXT_START,
  entityRefsFromPromptContext,
  extractEntityOccurrences,
  isSafeContextPath,
  stripPromptContext,
} from "./contextAttachments";

function entity(overrides: Partial<ChatEntityRef> = {}): ChatEntityRef {
  return {
    key: "character:mara",
    slug: "mara",
    name: "Mara",
    kind: "character",
    path: "bible/characters/mara.md",
    sourceId: "source.character",
    hasSheet: true,
    aliases: ["Mari"],
    excerpt: "Mara cuida el faro.",
    ...overrides,
  };
}

describe("prompt context attachments (T-3.19.3)", () => {
  it("includes the sheet path, frontmatter and a bounded excerpt", () => {
    const sheet = `---
name: Mara
aliases: [Mari]
---
# Mara

Mara cuida el faro y desconfía de los barcos.`;
    const result = buildPromptContext([{ entity: entity(), sheetText: sheet }]);

    expect(result.text.startsWith(CONTEXT_START)).toBe(true);
    expect(result.text.endsWith(CONTEXT_END)).toBe(true);
    expect(result.text).toContain("## Character: Mara");
    expect(result.text).toContain("Path: bible/characters/mara.md");
    expect(result.text).toContain("Frontmatter:\n---\nname: Mara");
    expect(result.text).toContain("Excerpt:\nMara cuida el faro");
    expect(result.text).not.toContain("# Mara");
  });

  it("falls back to document appearances when there is no sheet", () => {
    const result = buildPromptContext([
      {
        entity: entity({
          key: "character:mateo",
          slug: "mateo",
          name: "Mateo",
          path: null,
          hasSheet: false,
        }),
        occurrences: [
          { line: 4, text: "MATEO mira el dial." },
          { line: 9, text: "MATEO apaga la radio." },
        ],
      },
    ]);

    expect(result.text).toContain("Appearances in the active document:");
    expect(result.text).toContain("L4: MATEO mira el dial.");
    expect(result.text).toContain("L9: MATEO apaga la radio.");
    expect(result.text).toContain("Path: (no sheet)");
  });

  it("uses the index excerpt when there is no sheet or occurrence", () => {
    const result = buildPromptContext([
      {
        entity: entity({
          path: null,
          hasSheet: false,
          excerpt: "Mara aparece en el guion.",
        }),
      },
    ]);
    expect(result.text).toContain("Excerpt:\nMara aparece en el guion.");
  });

  it("deduplicates and keeps at most three entities", () => {
    const sources = [
      { entity: entity() },
      { entity: entity() },
      {
        entity: entity({
          key: "character:ana",
          slug: "ana",
          name: "Ana",
          path: "bible/characters/ana.md",
        }),
      },
      {
        entity: entity({
          key: "location:casa",
          slug: "casa",
          name: "Casa",
          kind: "location",
          path: "bible/locations/casa.md",
        }),
      },
      {
        entity: entity({
          key: "character:mateo",
          slug: "mateo",
          name: "Mateo",
          path: "bible/characters/mateo.md",
        }),
      },
    ];
    const result = buildPromptContext(sources);

    expect(result.entities.map((item) => item.name)).toEqual([
      "Mara",
      "Ana",
      "Casa",
    ]);
    expect(result.text.match(/## Character: Mara/g)).toHaveLength(1);
  });

  it("caps each entity section and the whole block", () => {
    const long = "palabra ".repeat(1_000);
    const perEntity = buildPromptContext(
      [{ entity: entity(), sheetText: `---\nname: Mara\n---\n${long}` }],
      { entityLimit: 300 },
    );
    const body = perEntity.text
      .slice(CONTEXT_START.length, -CONTEXT_END.length)
      .trim();
    expect(body.length).toBeLessThanOrEqual(300);

    const total = buildPromptContext(
      [
        { entity: entity(), sheetText: long },
        {
          entity: entity({
            key: "character:ana",
            slug: "ana",
            name: "Ana",
            path: "bible/characters/ana.md",
          }),
          sheetText: long,
        },
        {
          entity: entity({
            key: "location:casa",
            slug: "casa",
            name: "Casa",
            kind: "location",
            path: "bible/locations/casa.md",
          }),
          sheetText: long,
        },
      ],
      { entityLimit: 5_000, totalLimit: 1_000 },
    );
    expect(total.text.length).toBeLessThanOrEqual(1_000);
    expect(total.text.endsWith(CONTEXT_END)).toBe(true);
  });

  it("cuts long content at a word boundary", () => {
    const words = Array.from({ length: 100 }, (_, index) => `palabra${index}`);
    const result = buildPromptContext(
      [{ entity: entity(), sheetText: words.join(" ") }],
      { entityLimit: 300 },
    );
    const body = result.text
      .slice(CONTEXT_START.length, -CONTEXT_END.length)
      .trim();
    const lastWord = body.slice(0, -1).trimEnd().split(/\s+/).pop();
    expect(words).toContain(lastWord);
  });

  it("rejects absolute and traversal sheet paths", () => {
    expect(isSafeContextPath("bible/characters/mara.md")).toBe(true);
    expect(isSafeContextPath("../mara.md")).toBe(false);
    expect(isSafeContextPath("bible/../mara.md")).toBe(false);
    expect(isSafeContextPath("/etc/passwd")).toBe(false);
    expect(isSafeContextPath("bible//mara.md")).toBe(false);
  });

  it("extracts document occurrences by name or alias", () => {
    const content = [
      "INT. FARO - NOCHE",
      "",
      "MARA mira el mar.",
      "",
      "MARI entra.",
      "",
      "MARÍA sonríe.",
    ].join("\n");
    const occurrences = extractEntityOccurrences(content, {
      name: "Maria",
      aliases: ["Mari"],
    });
    expect(occurrences.map((item) => item.line)).toEqual([5, 7]);
    expect(
      extractEntityOccurrences(`${content}\nMARA sale.`, {
        name: "Mara",
        aliases: ["Mari"],
      }).map((item) => item.line),
    ).toEqual([3, 5, 8]);
  });

  it("restores entity references from the prompt block", () => {
    const block = buildPromptContext([
      { entity: entity() },
      {
        entity: entity({
          key: "location:casa",
          slug: "casa",
          name: "Casa",
          kind: "location",
          path: "bible/locations/casa.md",
        }),
      },
    ]).text;
    const refs = entityRefsFromPromptContext(`Hola\n\n${block}`);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({
      key: "character:mara",
      slug: "mara",
      name: "Mara",
      kind: "character",
      path: "bible/characters/mara.md",
      hasSheet: true,
    });
    expect(refs[1]).toMatchObject({
      key: "location:casa",
      slug: "casa",
      name: "Casa",
      kind: "location",
      path: "bible/locations/casa.md",
      hasSheet: true,
    });
  });

  it("appends context without changing text and strips it from history", () => {
    expect(appendPromptContext("Hola", "[ctx]")).toBe("Hola\n\n[ctx]");
    expect(appendPromptContext("", "[ctx]")).toBe("[ctx]");
    expect(appendPromptContext("Hola", "")).toBe("Hola");

    const text = `Hola\n\n${CONTEXT_START}\n## Character: Mara\n${CONTEXT_END}\n`;
    expect(stripPromptContext(text)).toBe("Hola");
    expect(stripPromptContext("Hola")).toBe("Hola");
  });

  it("does not let sheet content break the context markers", () => {
    const result = buildPromptContext([
      {
        entity: entity(),
        sheetText: `---\nname: Mara\n---\n${CONTEXT_END} texto`,
      },
    ]);
    expect(result.text.match(/\[\/BRADBIT_NARRATIVE_CONTEXT\]/g)).toHaveLength(
      1,
    );
    expect(stripPromptContext(`Hola\n\n${result.text}`)).toBe("Hola");
  });
});
