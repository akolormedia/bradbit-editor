import { FountainLineType } from "./fountain";

/**
 * Layout classes are applied as soon as Fountain classifies the current line,
 * so clicking a character cue or dialogue line never moves it back to the left
 * margin. The active line is formatted like the rest of the screenplay.
 */
export function fountainVisualLineClass(
  type: FountainLineType,
): string | null {
  if (type === "blank") return null;
  return `fountain-visual-${type}`;
}
