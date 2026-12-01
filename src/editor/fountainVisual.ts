import { FountainLineType } from "./fountain";

/**
 * Visual classes are only applied when the screenplay view is enabled. The
 * color classes stay active in both modes, but layout must never make the line
 * under the caret jump while the author is typing.
 */
export function fountainVisualLineClass(
  type: FountainLineType,
): string | null {
  if (type === "blank") return null;
  return `fountain-visual-${type}`;
}

export function fountainVisualApplies(
  type: FountainLineType,
  lineNumber: number,
  activeLine: number,
): boolean {
  return type !== "blank" && lineNumber !== activeLine;
}
