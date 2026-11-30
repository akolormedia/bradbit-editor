import { describe, expect, it } from "vitest";
import { ChatSkill } from "../types";
import {
  disabledSkillMentions,
  filterChatSkills,
  localizedSkillError,
  promptSkillAttachments,
  skillContentBody,
  skillMentions,
} from "./skillMentions";

function skill(overrides: Partial<ChatSkill> = {}): ChatSkill {
  return {
    id: "review",
    name: "Revisión de borrador",
    description: "Revisa continuidad y ritmo.",
    aliases: ["revisar"],
    active: true,
    ...overrides,
  };
}

describe("skill mentions in the chat composer (T-3.15.6)", () => {
  it("filters active skills by id, name, alias and description", () => {
    const skills = [
      skill(),
      skill({
        id: "voice",
        name: "Voz",
        description: "Notas de voz",
        aliases: [],
      }),
      skill({
        id: "release",
        name: "Release",
        description: "Prepara una versión",
        aliases: [],
        active: false,
      }),
    ];
    expect(filterChatSkills(skills, "rev").map((entry) => entry.id)).toEqual([
      "review",
    ]);
    expect(filterChatSkills(skills, "voz").map((entry) => entry.id)).toEqual([
      "voice",
    ]);
    expect(filterChatSkills(skills, "versión").map((entry) => entry.id)).toEqual([
      "release",
    ]);
    expect(filterChatSkills(skills, "").map((entry) => entry.id)).toEqual([
      "review",
      "voice",
      "release",
    ]);
  });

  it("finds explicit mentions, ignores emails and unknown files", () => {
    const text = "Revisa @review y luego @notas.md, escribe a ana@review.com";
    const mentions = skillMentions(text, [skill()]);
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ start: 7, end: 14, text: "@review" });
  });

  it("deduplicates repeated mentions and tolerates trailing punctuation", () => {
    const text = "@review revisa esto. Otra vez @review, por favor.";
    const attachments = promptSkillAttachments(text, [skill()]);
    expect(attachments).toHaveLength(1);
    expect(attachments[0].mention).toEqual({
      start: 0,
      end: 7,
      text: "@review",
    });

    const punctuated = skillMentions("Usa @review.", [skill()]);
    expect(punctuated[0].end).toBe(11);
    expect(punctuated[0].text).toBe("@review");
  });

  it("reports disabled skills separately", () => {
    const text = "@review y @release";
    const skills = [
      skill(),
      skill({ id: "release", name: "Release", active: false }),
    ];
    expect(skillMentions(text, skills)).toHaveLength(2);
    expect(
      disabledSkillMentions(text, skills).map((mention) => mention.skill.id),
    ).toEqual(["release"]);
  });

  it("translates runtime errors for missing and disabled skills", () => {
    expect(
      localizedSkillError(
        "OpenCode responded HTTP 400: Skill not found: review",
        "es",
      ),
    ).toContain("No se encontró la skill");
    expect(
      localizedSkillError(
        "OpenCode responded HTTP 400: Skill is disabled: review",
        "en",
      ),
    ).toContain("inactive");
    expect(localizedSkillError("Network down", "es")).toBe("Network down");
  });

  it("extracts only the instructions from a skill tool result", () => {
    expect(
      skillContentBody(
        '<skill_content name="Review">\n# Review\nRead the draft.\n</skill_content>',
      ),
    ).toBe("# Review\nRead the draft.");
    expect(skillContentBody("plain output")).toBe("");
  });
});
