import { NarrativeEntity } from "../symbols/context";

export type ContextTipKind = "missing-sheet" | "missing-sheets";

export interface ContextTip {
  id: string;
  kind: ContextTipKind;
  entities: NarrativeEntity[];
  count: number;
}

export const CONTEXT_TIP_COOLDOWN_MS = 10 * 60 * 1000;
export const CONTEXT_TIP_SESSION_LIMIT = 2;

/**
 * Local, deterministic rules. They only read the narrative context; no model
 * call, token use or file write happens here.
 */
export function buildContextTips(entities: NarrativeEntity[]): ContextTip[] {
  const missing: NarrativeEntity[] = [];
  const seen = new Set<string>();
  for (const entity of entities) {
    if (!entity.usedInDocument || entity.hasSheet) continue;
    if (seen.has(entity.key)) continue;
    seen.add(entity.key);
    missing.push(entity);
  }
  if (missing.length === 0) return [];

  const tips: ContextTip[] = [];
  if (missing.length >= 3) {
    tips.push({
      id: "missing-sheets",
      kind: "missing-sheets",
      entities: missing.slice(0, 5),
      count: missing.length,
    });
  }
  for (const entity of missing) {
    tips.push({
      id: `missing-sheet:${entity.key}`,
      kind: "missing-sheet",
      entities: [entity],
      count: 1,
    });
  }
  return tips;
}

/**
 * Shows one tip at a time. The active tip survives a temporary hide (typing,
 * streaming) and only consumes the session slot when it is first selected.
 * Closing a tip starts the cooldown; dismissed and used tips do not return
 * during the same session.
 */
export class ContextTipScheduler {
  private activeId: string | null = null;
  private readonly used = new Set<string>();
  private shownCount = 0;
  private lastClosedAt: number | null = null;

  constructor(
    private readonly cooldownMs = CONTEXT_TIP_COOLDOWN_MS,
    private readonly sessionLimit = CONTEXT_TIP_SESSION_LIMIT,
  ) {}

  next(tips: ContextTip[], now: number): ContextTip | null {
    if (tips.length === 0) {
      this.activeId = null;
      return null;
    }
    if (this.activeId) {
      const active = tips.find((tip) => tip.id === this.activeId);
      if (active) return active;
      this.activeId = null;
    }
    if (this.shownCount >= this.sessionLimit) return null;
    if (
      this.lastClosedAt !== null &&
      now - this.lastClosedAt < this.cooldownMs
    ) {
      return null;
    }
    const next = tips.find((tip) => !this.used.has(tip.id));
    if (!next) return null;
    this.activeId = next.id;
    this.used.add(next.id);
    this.shownCount += 1;
    return next;
  }

  close(id: string, now: number): void {
    if (this.activeId === id) this.activeId = null;
    this.used.add(id);
    this.lastClosedAt = now;
  }

  reset(): void {
    this.activeId = null;
    this.used.clear();
    this.shownCount = 0;
    this.lastClosedAt = null;
  }

  get shownTips(): number {
    return this.shownCount;
  }
}
