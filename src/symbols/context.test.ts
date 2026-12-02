import { describe, expect, it, vi } from "vitest";
import { SymbolEntry, SymbolIndex } from "./index";
import {
  buildNarrativeContext,
  NarrativeContextCache,
  narrativeSlug,
  normalizeNarrativeName,
} from "./context";

function entry(name: string, aliases: string[] = []): SymbolEntry {
  return {
    name,
    aliases,
    sourceId: `source.${name.toLowerCase()}`,
    kind: "character",
    path: `bible/characters/${name.toLowerCase()}.md`,
    excerpt: `${name} aparece en la historia.`,
  };
}

describe("narrative context index (T-3.19.1)", () => {
  it("resolves aliases to the canonical sheet and keeps its excerpt", () => {
    const index: SymbolIndex = new Map([
      ["character", [entry("Ana", ["Anita", "La niña"])]],
    ]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "Anita" },
    ]);

    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      name: "Ana",
      aliases: ["Anita", "La niña"],
      kind: "character",
      hasSheet: true,
      usedInDocument: true,
      path: "bible/characters/ana.md",
      excerpt: "Ana aparece en la historia.",
    });
  });

  it("deduplicates repeated names and sheets with the same key", () => {
    const index: SymbolIndex = new Map([
      [
        "character",
        [entry("Ana", ["Anita"]), entry("Ana", ["La niña"])],
      ],
    ]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "Ana" },
      { kind: "character", name: "Anita" },
      { kind: "character", name: "Ana" },
    ]);

    expect(entities).toHaveLength(1);
    expect(entities[0].aliases).toEqual(["Anita", "La niña"]);
    expect(entities[0].usedInDocument).toBe(true);
  });

  it("matches names without case or accents and produces stable slugs", () => {
    const index: SymbolIndex = new Map([
      [
        "character",
        [
          {
            ...entry("María"),
            aliases: ["Mari"],
          },
        ],
      ],
    ]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "MARIA" },
    ]);

    expect(entities[0]).toMatchObject({
      name: "María",
      slug: "maria",
      key: "character:maria",
      usedInDocument: true,
    });
    expect(normalizeNarrativeName("  Casa   de las   Mareas ")).toBe(
      "casa de las mareas",
    );
    expect(narrativeSlug("Casa de las Mareas")).toBe("casa-de-las-mareas");
    expect(narrativeSlug("¿Quién?")).toBe("quien");
  });

  it("resolves slugs for canonical names and aliases", () => {
    const location = {
      ...entry("Casa de las Mareas"),
      kind: "location",
      path: "bible/locations/casa.md",
    };
    const index: SymbolIndex = new Map([
      ["character", [entry("Ana", ["La niña"])]],
      ["location", [location]],
    ]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "la-nina" },
      { kind: "location", name: "casa-de-las-mareas" },
    ]);

    expect(
      entities.find((entity) => entity.name === "Ana")?.usedInDocument,
    ).toBe(true);
    expect(
      entities.find((entity) => entity.name === "Casa de las Mareas")
        ?.usedInDocument,
    ).toBe(true);
  });

  it("keeps names without a sheet as used entities with no path", () => {
    const index: SymbolIndex = new Map([["character", [entry("Ana")]]]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "Mateo" },
      { kind: "location", name: "El faro" },
    ]);

    expect(entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Mateo",
          key: "character:mateo",
          slug: "mateo",
          hasSheet: false,
          usedInDocument: true,
          path: null,
          excerpt: "",
        }),
        expect.objectContaining({
          name: "El faro",
          key: "location:el faro",
          slug: "el-faro",
          hasSheet: false,
          usedInDocument: true,
        }),
      ]),
    );
  });

  it("ranks document entities first and limits each kind", () => {
    const index: SymbolIndex = new Map([["character", [entry("Ana")]]]);
    const entities = buildNarrativeContext(index, [
      { kind: "character", name: "Mateo" },
      { kind: "character", name: "María" },
    ]);

    expect(entities.map((entity) => entity.name)).toEqual([
      "María",
      "Mateo",
      "Ana",
    ]);
    expect(buildNarrativeContext(index, [], { limitPerKind: 0 })).toEqual([]);
  });

  it("handles large projects without duplicate keys", () => {
    const sheets = Array.from({ length: 300 }, (_, index) =>
      entry(`Personaje ${index}`),
    );
    const index: SymbolIndex = new Map([["character", sheets]]);
    const used = Array.from({ length: 1_200 }, (_, index) => ({
      kind: "character",
      name: `Extra ${index}`,
    }));
    const entities = buildNarrativeContext(index, used, { limitPerKind: 500 });

    expect(entities).toHaveLength(500);
    expect(entities.every((entity) => entity.usedInDocument)).toBe(true);
    expect(new Set(entities.map((entity) => entity.key)).size).toBe(500);
  });

  it("caches by key and invalidates explicitly", () => {
    const cache = new NarrativeContextCache();
    const value = buildNarrativeContext(new Map(), []);
    const build = vi.fn(() => value);

    const first = cache.get("project:a", build);
    expect(cache.get("project:a", build)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);

    cache.get("project:b", build);
    expect(build).toHaveBeenCalledTimes(2);

    cache.invalidate();
    cache.get("project:b", build);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it("keeps a small LRU cache and evicts the least recently used key", () => {
    const cache = new NarrativeContextCache(2);
    const build = vi.fn(() => []);

    cache.get("a", build);
    cache.get("b", build);
    cache.get("a", build);
    cache.get("c", build);
    cache.get("b", build);

    expect(build).toHaveBeenCalledTimes(4);
  });
});
