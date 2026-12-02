import { describe, expect, it } from "vitest";
import { NarrativeEntity } from "../symbols/context";
import { ChatSkill } from "../types";
import {
  entityMentionToken,
  entityMentions,
  filterNarrativeEntities,
  promptEntityRefs,
  resolveEntityToken,
} from "./entityMentions";

function entity(overrides: Partial<NarrativeEntity> = {}): NarrativeEntity {
  const name = overrides.name ?? "Mara";
  const kind = overrides.kind ?? "character";
  const slug = overrides.slug ?? name.toLowerCase().replace(/\s+/g, "-");
  return {
    key: `${kind}:${slug}`,
    slug,
    name,
    aliases: [],
    kind,
    sourceId: `source.${kind}`,
    path: `bible/${kind}s/${slug}.md`,
    excerpt: `${name} aparece en la historia.`,
    hasSheet: true,
    usedInDocument: true,
    ...overrides,
  };
}

function skill(id: string): ChatSkill {
  return {
    id,
    name: id,
    description: "",
    aliases: [],
    active: true,
  };
}

const mara = entity();
const maraLocation = entity({
  name: "Mara",
  kind: "location",
  path: "bible/locations/mara.md",
});
const ana = entity({ name: "Ana", aliases: ["Anita", "La niña"] });
const maria = entity({ name: "María" });
const casa = entity({
  name: "Casa de las Mareas",
  kind: "location",
  path: "bible/locations/casa.md",
});

describe("entity mentions in the chat composer (T-3.19.2)", () => {
  it("filters by name, alias and slug", () => {
    expect(filterNarrativeEntities([ana, maria, casa], "ani")).toEqual([ana]);
    expect(filterNarrativeEntities([ana, maria, casa], "maria")).toEqual([
      maria,
    ]);
    expect(filterNarrativeEntities([ana, maria, casa], "casa-de")).toEqual([
      casa,
    ]);
    expect(filterNarrativeEntities([ana, maria, casa], "la-nina")).toEqual([
      ana,
    ]);
    expect(filterNarrativeEntities([ana, maria, casa], "", 1)).toEqual([ana]);
  });

  it("inserts a plain slug when it is unique", () => {
    expect(entityMentionToken(mara, [mara, ana])).toBe("mara");
    expect(entityMentionToken(casa, [casa])).toBe("casa-de-las-mareas");
  });

  it("qualifies the token when a slug collides with another kind or skill", () => {
    expect(entityMentionToken(mara, [mara, maraLocation])).toBe(
      "character/mara",
    );
    expect(entityMentionToken(maraLocation, [mara, maraLocation])).toBe(
      "location/mara",
    );
    expect(entityMentionToken(mara, [mara], [skill("mara")])).toBe(
      "character/mara",
    );
  });

  it("resolves canonical names, aliases, slugs and qualified tokens", () => {
    expect(resolveEntityToken("mara", [mara, ana])).toBe(mara);
    expect(resolveEntityToken("anita", [mara, ana])).toBe(ana);
    expect(resolveEntityToken("maria", [maria])).toBe(maria);
    expect(resolveEntityToken("casa-de-las-mareas", [casa])).toBe(casa);
    expect(resolveEntityToken("location/mara", [mara, maraLocation])).toBe(
      maraLocation,
    );
    expect(resolveEntityToken("character/mara", [mara, maraLocation])).toBe(
      mara,
    );
  });

  it("gives skills priority and prefers characters when two kinds collide", () => {
    expect(resolveEntityToken("mara", [mara, maraLocation])).toBe(mara);
    expect(resolveEntityToken("mara", [mara, maraLocation], [skill("mara")])).toBe(
      null,
    );
    expect(resolveEntityToken("mara.", [mara])).toBe(mara);
    expect(resolveEntityToken("desconocido", [mara])).toBeNull();
  });

  it("finds mentions with punctuation and deduplicates them", () => {
    const text = "Habla con @mara, @anita y @mara.";
    const mentions = entityMentions(text, [mara, ana], []);
    expect(mentions).toHaveLength(2);
    expect(mentions.map((mention) => mention.entity.name)).toEqual([
      "Mara",
      "Ana",
    ]);
    expect(mentions[0]).toMatchObject({
      start: 10,
      end: 15,
      text: "@mara",
    });
  });

  it("leaves files and skills out of the entity references", () => {
    const text = "Revisa @notas.md, usa @review y habla con @mara.";
    const mentions = entityMentions(text, [mara], [skill("review")]);
    expect(mentions).toHaveLength(1);
    expect(mentions[0].entity).toBe(mara);
  });

  it("caps prompt references to three entities per message", () => {
    const text = "@mara @ana @maria @casa";
    expect(promptEntityRefs(text, [mara, ana, maria, casa])).toHaveLength(3);
  });

  it("builds message references with the sheet data", () => {
    expect(promptEntityRefs("Habla con @mara", [mara])).toEqual([
      {
        key: "character:mara",
        slug: "mara",
        name: "Mara",
        kind: "character",
        path: "bible/characters/mara.md",
        sourceId: "source.character",
        hasSheet: true,
        aliases: [],
        excerpt: "Mara aparece en la historia.",
      },
    ]);
  });
});
