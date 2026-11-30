import { describe, expect, it } from "vitest";
import { SkillActivationState, SkillInfo } from "../types";
import {
  EMPTY_SKILL_ACTIVATION,
  effectiveActivationValue,
  globalActivationValue,
  hasGlobalOverride,
  projectActivationValue,
  projectOverride,
  skillActivationKey,
} from "./skillActivation";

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

function activation(
  overrides: Partial<SkillActivationState> = {},
): SkillActivationState {
  return { ...EMPTY_SKILL_ACTIVATION, ...overrides };
}

describe("skill activation helpers (T-3.15.5)", () => {
  it("builds the same stable key as the backend", () => {
    expect(skillActivationKey(skill())).toBe("global:app:review");
    expect(
      skillActivationKey(skill({ scope: "project", source: "kit" })),
    ).toBe("project:kit:review");
  });

  it("defaults everything to active", () => {
    const state = activation();
    expect(globalActivationValue(state, "global:app:review")).toBe(true);
    expect(projectActivationValue(state, "global:app:review")).toBe(true);
    expect(effectiveActivationValue(state, "global:app:review")).toBe(true);
    expect(projectOverride(state, "global:app:review")).toBeUndefined();
    expect(hasGlobalOverride(state, "global:app:review")).toBe(false);
  });

  it("uses the project override over the global value", () => {
    const state = activation({
      global: { "global:app:review": true, "global:app:voice": false },
      project: { "global:app:review": false },
      effective: { "global:app:review": false, "global:app:voice": false },
    });
    expect(globalActivationValue(state, "global:app:review")).toBe(true);
    expect(projectOverride(state, "global:app:review")).toBe(false);
    expect(projectActivationValue(state, "global:app:review")).toBe(false);
    expect(effectiveActivationValue(state, "global:app:review")).toBe(false);
    expect(projectActivationValue(state, "global:app:voice")).toBe(false);
    expect(hasGlobalOverride(state, "global:app:voice")).toBe(true);
  });

  it("falls back to the project value when the effective map is missing a key", () => {
    const state = activation({
      global: { "global:app:review": false },
      project: {},
      effective: {},
    });
    expect(effectiveActivationValue(state, "global:app:review")).toBe(false);
  });
});
