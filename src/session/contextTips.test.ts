import { describe, expect, it } from "vitest";
import { NarrativeEntity } from "../symbols/context";
import {
  buildContextTips,
  ContextTipScheduler,
} from "./contextTips";

function entity(overrides: Partial<NarrativeEntity> = {}): NarrativeEntity {
  const name = overrides.name ?? "Mara";
  const kind = overrides.kind ?? "character";
  const slug = overrides.slug ?? name.toLowerCase();
  return {
    key: `${kind}:${slug}`,
    slug,
    name,
    aliases: [],
    kind,
    sourceId: `source.${kind}`,
    path: null,
    excerpt: "",
    hasSheet: false,
    usedInDocument: true,
    ...overrides,
  };
}

describe("contextual suggestions (T-3.19.4)", () => {
  it("suggests a sheet only for entities used without one", () => {
    const tips = buildContextTips([
      entity({ name: "Mara" }),
      entity({
        name: "Casa",
        kind: "location",
        hasSheet: true,
        path: "bible/locations/casa.md",
      }),
      entity({ name: "Mateo", usedInDocument: false }),
    ]);

    expect(tips).toHaveLength(1);
    expect(tips[0]).toMatchObject({
      id: "missing-sheet:character:mara",
      kind: "missing-sheet",
    });
    expect(tips[0].entities[0].name).toBe("Mara");
  });

  it("aggregates three or more missing sheets and keeps individual tips", () => {
    const tips = buildContextTips([
      entity({ name: "Mara" }),
      entity({ name: "Mateo" }),
      entity({ name: "Casa", kind: "location" }),
    ]);

    expect(tips.map((tip) => tip.id)).toEqual([
      "missing-sheets",
      "missing-sheet:character:mara",
      "missing-sheet:character:mateo",
      "missing-sheet:location:casa",
    ]);
    expect(tips[0].entities).toHaveLength(3);
    expect(tips[0].count).toBe(3);
  });

  it("deduplicates repeated entities and returns nothing without gaps", () => {
    expect(
      buildContextTips([
        entity({ name: "Mara" }),
        entity({ name: "Mara" }),
      ]),
    ).toHaveLength(1);
    expect(
      buildContextTips([
        entity({
          name: "Mara",
          hasSheet: true,
          path: "bible/characters/mara.md",
        }),
      ]),
    ).toEqual([]);
  });

  it("shows one tip at a time and respects the cooldown", () => {
    const tips = buildContextTips([
      entity({ name: "Mara" }),
      entity({ name: "Mateo" }),
    ]);
    const scheduler = new ContextTipScheduler(1_000, 2);

    expect(scheduler.next(tips, 0)?.id).toBe("missing-sheet:character:mara");
    expect(scheduler.next(tips, 0)?.id).toBe("missing-sheet:character:mara");
    expect(scheduler.shownTips).toBe(1);

    scheduler.close("missing-sheet:character:mara", 100);
    expect(scheduler.next(tips, 500)).toBeNull();
    expect(scheduler.next(tips, 1_200)?.id).toBe(
      "missing-sheet:character:mateo",
    );
  });

  it("keeps the active tip while it is temporarily hidden", () => {
    const tips = buildContextTips([entity({ name: "Mara" })]);
    const scheduler = new ContextTipScheduler();
    expect(scheduler.next(tips, 0)?.id).toBe("missing-sheet:character:mara");
    expect(scheduler.next(tips, 60_000)?.id).toBe(
      "missing-sheet:character:mara",
    );
    expect(scheduler.shownTips).toBe(1);
  });

  it("limits tips per session and resets for another project", () => {
    const tips = buildContextTips([
      entity({ name: "Mara" }),
      entity({ name: "Mateo" }),
      entity({ name: "Casa", kind: "location" }),
    ]);
    const scheduler = new ContextTipScheduler(0, 2);

    expect(scheduler.next(tips, 0)?.id).toBe("missing-sheets");
    scheduler.close("missing-sheets", 0);
    expect(scheduler.next(tips, 0)?.id).toBe(
      "missing-sheet:character:mara",
    );
    scheduler.close("missing-sheet:character:mara", 0);
    expect(scheduler.next(tips, 0)).toBeNull();

    scheduler.reset();
    expect(scheduler.next(tips, 0)?.id).toBe("missing-sheets");
  });
});
