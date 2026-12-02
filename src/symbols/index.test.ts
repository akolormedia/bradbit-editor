import { describe, expect, it } from "vitest";
import { FileTreeNode } from "../types";
import {
  collectSourceFilePaths,
  extractSymbolExcerpt,
  loadSymbolIndex,
  parseSymbolDocument,
  symbolNames,
} from "./index";

const charSource = {
  id: "screenplay.characters",
  language: "fountain",
  kind: "character",
  include: ["bible/characters/**/*.md"],
  name: "frontmatter.name",
  aliases: ["frontmatter.aliases"],
  fallback: "heading",
};

const locationSource = {
  id: "screenplay.locations",
  language: "fountain",
  kind: "location",
  include: ["bible/locations/**/*.md"],
  name: "heading",
};

function tree(): FileTreeNode[] {
  return [
    {
      name: "bible",
      path: "bible",
      isDir: true,
      isConfig: false,
      children: [
        {
          name: "characters",
          path: "bible/characters",
          isDir: true,
          isConfig: false,
          children: [
            {
              name: "ana.md",
              path: "bible/characters/ana.md",
              isDir: false,
              isConfig: false,
            },
            {
              name: "ana-duplicate.md",
              path: "bible/characters/ana-duplicate.md",
              isDir: false,
              isConfig: false,
            },
            {
              name: "_template.md",
              path: "bible/characters/_template.md",
              isDir: false,
              isConfig: false,
            },
          ],
        },
        {
          name: "locations",
          path: "bible/locations",
          isDir: true,
          isConfig: false,
          children: [
            {
              name: "casa.md",
              path: "bible/locations/casa.md",
              isDir: false,
              isConfig: false,
            },
          ],
        },
      ],
    },
  ];
}

describe("generic symbol index", () => {
  it("reads names and aliases through source selectors", () => {
    const entry = parseSymbolDocument(
      `---
name: Ana
aliases: [Anita, La niña]
---
# Ana`,
      charSource,
      "bible/characters/ana.md",
    );
    expect(entry).toEqual({
      name: "Ana",
      aliases: ["Anita", "La niña"],
      sourceId: "screenplay.characters",
      kind: "character",
      path: "bible/characters/ana.md",
      excerpt: "",
    });
  });

  it("builds a bounded excerpt without frontmatter or title", () => {
    const markdown = `---
name: Ana
---
# Ana

Primera línea de la ficha.

Segunda línea con más contexto.`;
    const excerpt = extractSymbolExcerpt(markdown);
    expect(excerpt).toBe(
      "Primera línea de la ficha.\n\nSegunda línea con más contexto.",
    );
  });

  it("cuts long excerpts at a word boundary and keeps the limit", () => {
    const excerpt = extractSymbolExcerpt(`# Ana\n\n${"palabra ".repeat(200)}`, 80);
    expect(excerpt.length).toBeLessThanOrEqual(80);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).not.toContain("  ");
  });

  it("keeps the path, kind and excerpt in loaded entries", async () => {
    const index = await loadSymbolIndex(
      tree(),
      [charSource],
      async () => "---\nname: Ana\n---\n# Ana\n\nUna ficha breve.",
    );
    expect(index.get("character")?.[0]).toMatchObject({
      name: "Ana",
      kind: "character",
      path: "bible/characters/ana-duplicate.md",
      excerpt: "Una ficha breve.",
    });
  });

  it("falls back to the first heading or filename", () => {
    expect(
      parseSymbolDocument("# Casa de Ana\n", locationSource, "bible/locations/casa.md"),
    ).toMatchObject({ name: "Casa de Ana" });
    expect(
      parseSymbolDocument("Sin título\n", charSource, "bible/characters/elena.md"),
    ).toMatchObject({ name: "Elena" });
  });

  it("collects only declared files and skips templates", () => {
    expect(collectSourceFilePaths(tree(), charSource)).toEqual([
      "bible/characters/ana-duplicate.md",
      "bible/characters/ana.md",
    ]);
    expect(collectSourceFilePaths(tree(), locationSource)).toEqual([
      "bible/locations/casa.md",
    ]);
  });

  it("loads, deduplicates and exposes names plus aliases by kind", async () => {
    const files = new Map([
      [
        "bible/characters/ana.md",
        "---\nname: Ana\naliases: [Anita]\n---\n",
      ],
      [
        "bible/characters/ana-duplicate.md",
        "---\nname: Ana\naliases: [La niña]\n---\n",
      ],
      ["bible/locations/casa.md", "# Casa de Ana\n"],
    ]);
    const index = await loadSymbolIndex(
      tree(),
      [charSource, locationSource],
      async (path) => files.get(path) ?? "",
    );

    expect(symbolNames(index, "character")).toEqual([
      "Ana",
      "Anita",
      "La niña",
    ]);
    expect(symbolNames(index, "location")).toEqual(["Casa de Ana"]);
  });
});
