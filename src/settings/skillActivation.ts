import { SkillActivationState, SkillInfo } from "../types";

export const EMPTY_SKILL_ACTIVATION: SkillActivationState = {
  global: {},
  project: {},
  effective: {},
  hasProject: false,
};

/**
 * Must match `skill_activation::skill_key` in the Rust backend.
 */
export function skillActivationKey(skill: SkillInfo): string {
  return `${skill.scope}:${skill.source}:${skill.id}`;
}

export function globalActivationValue(
  state: SkillActivationState,
  key: string,
): boolean {
  return state.global[key] ?? true;
}

export function projectOverride(
  state: SkillActivationState,
  key: string,
): boolean | undefined {
  return Object.prototype.hasOwnProperty.call(state.project, key)
    ? state.project[key]
    : undefined;
}

export function projectActivationValue(
  state: SkillActivationState,
  key: string,
): boolean {
  return projectOverride(state, key) ?? globalActivationValue(state, key);
}

export function effectiveActivationValue(
  state: SkillActivationState,
  key: string,
): boolean {
  return state.effective[key] ?? projectActivationValue(state, key);
}

export function hasGlobalOverride(
  state: SkillActivationState,
  key: string,
): boolean {
  return Object.prototype.hasOwnProperty.call(state.global, key);
}
