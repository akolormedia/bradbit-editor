import { FountainFont } from "../types";
import { FountainLineType } from "./fountain";

export const MIN_FOUNTAIN_COLUMN_WIDTH = 44;
export const MAX_FOUNTAIN_COLUMN_WIDTH = 80;
export const DEFAULT_FOUNTAIN_COLUMN_WIDTH = 64;

export function clampFountainColumnWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FOUNTAIN_COLUMN_WIDTH;
  return Math.min(
    MAX_FOUNTAIN_COLUMN_WIDTH,
    Math.max(MIN_FOUNTAIN_COLUMN_WIDTH, Math.round(value)),
  );
}

export function fountainFontFamily(font: FountainFont): string {
  switch (font) {
    case "editor":
      return "var(--font-editor)";
    case "courier":
      return '"Courier Prime", "Courier New", Courier, monospace';
    default:
      return "var(--font-mono)";
  }
}

export function fountainCompositionStyle(settings: {
  fountainColumnWidth: number;
  fountainFont: FountainFont;
}): string {
  const width = clampFountainColumnWidth(settings.fountainColumnWidth);
  return `--fountain-column: ${width}ch; --fountain-font: ${fountainFontFamily(settings.fountainFont)};`;
}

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
