import { describe, expect, it } from "vitest";
import { SkillInfo } from "../types";
import {
  canReplaceConflict,
  formatTransferBytes,
  importConflict,
  sourceBaseName,
  uniqueImportId,
  validImportId,
} from "./skillTransfer";

function skill(overrides: Partial<SkillInfo> = {}): SkillInfo {
  return {
    id: "review",
    name: "Review",
    description: "Review a draft",
    aliases: [],
    i18n: {},
    source: "app",
    scope: "global",
    path: "/skills/review/SKILL.md",
    root: "/skills",
    relativePath: "review/SKILL.md",
    format: "directory",
    valid: true,
    errors: [],
    warnings: [],
    autoinvoke: true,
    disableModelInvocation: false,
    files: [],
    effective: true,
    overriddenBy: null,
    ...overrides,
  };
}


describe("skill transfer helpers (T-3.15.4)", () => {
  it("finds conflicts by ID and scope, ignoring case", () => {
    const skills = [
      skill({ id: "review", scope: "global" }),
      skill({ id: "review", scope: "project" }),
    ];
    expect(importConflict(skills, "Review", "global")?.scope).toBe("global");
    expect(importConflict(skills, "review", "project")?.scope).toBe("project");
    expect(importConflict(skills, "missing", "project")).toBeUndefined();
  });

  it("only allows replacing app-managed skills", () => {
    expect(canReplaceConflict(skill({ source: "app", scope: "global" }))).toBe(
      true,
    );
    expect(canReplaceConflict(skill({ source: "kit", scope: "project" }))).toBe(
      true,
    );
    expect(canReplaceConflict(skill({ source: "opencode" }))).toBe(false);
    expect(canReplaceConflict(undefined)).toBe(false);
  });

  it("validates import IDs with the same kebab-case rule", () => {
    expect(validImportId("review-draft")).toBe(true);
    expect(validImportId("review2")).toBe(true);
    expect(validImportId("Review Draft")).toBe(false);
    expect(validImportId("review_2")).toBe(false);
    expect(validImportId("a".repeat(65))).toBe(false);
  });

  it("suggests a free ID for the selected scope", () => {
    const skills = [
      skill({ id: "review", scope: "project" }),
      skill({ id: "review-2", scope: "project" }),
    ];
    expect(uniqueImportId("review", skills, "project")).toBe("review-3");
    expect(uniqueImportId("review", skills, "global")).toBe("review");
    expect(uniqueImportId("Review Draft", [], "global")).toBe("review-draft");
  });

  it("formats sizes and source names", () => {
    expect(formatTransferBytes(12)).toBe("12 B");
    expect(formatTransferBytes(2048)).toBe("2.0 KB");
    expect(formatTransferBytes(2 * 1024 * 1024)).toBe("2.0 MB");
    expect(sourceBaseName("/tmp/my-skill")).toBe("my-skill");
    expect(sourceBaseName("C:\\skills\\my-skill.zip")).toBe("my-skill.zip");
  });
});
