import { describe, expect, it } from "vitest";
import { SkillEditData, SkillInfo } from "../types";
import {
  buildSkillDraft,
  draftFromEditData,
  duplicateDraftFrom,
  editorFilesFrom,
  emptySkillDraft,
  slugifySkillId,
  uniqueSkillId,
  validateDraftBasics,
  validateSupportFilePath,
} from "./skillEditor";

function skill(overrides: Partial<SkillInfo> = {}): SkillInfo {
  return {
    id: "review",
    name: "Review",
    description: "Review a draft",
    aliases: ["check"],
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

function editData(overrides: Partial<SkillEditData> = {}): SkillEditData {
  return {
    info: skill({
      i18n: {
        es: {
          name: "Revisión",
          description: "Revisa un borrador",
          aliases: ["revisar"],
        },
      },
      disableModelInvocation: true,
    }),
    body: "# Review\n\nBody\n",
    files: [
      {
        path: "references/policy.md",
        editable: true,
        content: "Policy\n",
        size: 7,
        error: null,
      },
      {
        path: "images/cover.png",
        editable: false,
        content: null,
        size: 120,
        error: "Binary file",
      },
    ],
    ...overrides,
  };
}

describe("skill editor helpers (T-3.15.3)", () => {
  it("builds an empty draft with safe defaults", () => {
    const draft = emptySkillDraft();
    expect(draft.id).toBe("");
    expect(draft.autoinvoke).toBe(true);
    expect(draft.disableModelInvocation).toBe(false);
    expect(draft.files).toEqual([]);
  });

  it("maps edit data into a draft without binary files", () => {
    const draft = draftFromEditData(editData());
    expect(draft.id).toBe("review");
    expect(draft.name).toBe("Review");
    expect(draft.aliases).toEqual(["check"]);
    expect(draft.i18n.es?.name).toBe("Revisión");
    expect(draft.disableModelInvocation).toBe(true);
    expect(draft.body).toContain("Body");
    expect(draft.files).toEqual([
      { path: "references/policy.md", content: "Policy\n" },
    ]);
  });

  it("suggests a unique copy ID and name", () => {
    const skills = [
      skill({ id: "review", scope: "global" }),
      skill({ id: "review-copy", scope: "global" }),
      skill({ id: "review-copy-2", scope: "global" }),
    ];
    const draft = duplicateDraftFrom(editData(), skills, "global", "es");
    expect(draft.id).toBe("review-copy-3");
    expect(draft.name).toBe("Review (copia)");
    expect(draft.i18n.es?.name).toBe("Revisión (copia)");
    expect(draft.files).toHaveLength(1);
  });

  it("sanitizes IDs and respects the scope when finding a free ID", () => {
    expect(slugifySkillId("Revisión de borrador")).toBe("revision-de-borrador");
    expect(slugifySkillId("  Git & Release!! ")).toBe("git-release");
    expect(uniqueSkillId("Review Draft", [], "global")).toBe("review-draft");
    expect(
      uniqueSkillId("review", [skill({ id: "review", scope: "global" })], "project"),
    ).toBe("review");
    expect(
      uniqueSkillId("a".repeat(64), [skill({ id: "a".repeat(64), scope: "global" })], "global"),
    ).toMatch(/^a+-2$/);
  });

  it("validates the required fields", () => {
    const draft = emptySkillDraft();
    expect(validateDraftBasics(draft)).toBe("settingsSkillEditorErrorId");
    draft.id = "Review Draft";
    expect(validateDraftBasics(draft)).toBe("settingsSkillEditorErrorId");
    draft.id = "review-draft";
    draft.name = "Review";
    expect(validateDraftBasics(draft)).toBe(
      "settingsSkillEditorErrorDescription",
    );
    draft.description = "Review a draft";
    expect(validateDraftBasics(draft)).toBeNull();
  });

  it("rejects unsafe or duplicate support file paths", () => {
    const existing = ["references/policy.md"];
    for (const path of [
      "../outside.md",
      "/etc/passwd",
      "bad\\windows.md",
      ".hidden/file.md",
      "node_modules/file.js",
      "references/SKILL.md",
      "",
      "a/b/c/d/e/f/g.md",
    ]) {
      expect(validateSupportFilePath(path, existing)).toBe(
        "settingsSkillEditorFileError",
      );
    }
    expect(validateSupportFilePath("references/policy.md", existing)).toBe(
      "settingsSkillEditorFileExists",
    );
    expect(validateSupportFilePath("references/checklist.md", existing)).toBeNull();
  });

  it("only sends changed files and keeps binary files untouched", () => {
    const files = editorFilesFrom(editData());
    const draft = buildSkillDraft(
      { ...emptySkillDraft(), id: "review", name: "Review", description: "D" },
      files,
      ["images/cover.png"],
    );
    expect(files).toHaveLength(2);
    expect(files[1].editable).toBe(false);
    expect(draft.files).toEqual([]);
    expect(draft.removedFiles).toEqual(["images/cover.png"]);

    files[0].content = "Updated policy\n";
    const changed = buildSkillDraft(emptySkillDraft(), files, []);
    expect(changed.files).toEqual([
      { path: "references/policy.md", content: "Updated policy\n" },
    ]);
  });
});
