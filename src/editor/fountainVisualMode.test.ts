// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BradbitCodeMirror } from "./codemirror";
import { DEFAULT_SETTINGS } from "../workspace/state";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    }) as unknown as DOMRectList;
}

const source = `INT. SALA DE CONTROL - NOCHE

El viento azota las cristaleras.

MATEO
(hacia el transmisor)
Costera San Juan, aquí Faro Punta Negra.

Silencio prolongado.

EXT. CAMINO - CONTINUO

La lluvia borra las huellas.
`;

function mount() {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const editor = new BradbitCodeMirror(parent, DEFAULT_SETTINGS, {
    onContentChange: () => undefined,
    onCursorChange: () => undefined,
    onSaveShortcut: () => undefined,
  });
  editor.openDocument("script/test.fountain", source, DEFAULT_SETTINGS);
  return { parent, editor };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Fountain visual mode (T-3.16.1)", () => {
  it("keeps the active line in its visual position", () => {
    const { parent } = mount();
    expect(parent.querySelector(".cm-editor.cm-fountain-visual")).not.toBeNull();
    expect(parent.querySelector(".fountain-visual-character")).not.toBeNull();
    expect(parent.querySelector(".fountain-visual-dialogue")).not.toBeNull();
    expect(parent.querySelector(".fountain-visual-parenthetical")).not.toBeNull();

    const firstLine = parent.querySelector<HTMLElement>(".cm-line");
    expect(firstLine?.classList.contains("fountain-line-scene")).toBe(true);
    expect(firstLine?.classList.contains("fountain-visual-scene")).toBe(true);
    expect(parent.querySelectorAll(".fountain-visual-scene").length).toBe(2);
  });

  it("applies column and font variables and updates them live", () => {
    const { parent, editor } = mount();
    const root = parent.querySelector<HTMLElement>(
      ".cm-editor.cm-fountain-visual",
    )!;
    expect(root.style.getPropertyValue("--fountain-column")).toBe("64ch");
    expect(root.style.getPropertyValue("--fountain-font")).toContain(
      "--font-mono",
    );

    editor.applySettings({
      ...DEFAULT_SETTINGS,
      fountainColumnWidth: 72,
      fountainFont: "courier",
    });
    const updated = parent.querySelector<HTMLElement>(
      ".cm-editor.cm-fountain-visual",
    )!;
    expect(updated.style.getPropertyValue("--fountain-column")).toBe("72ch");
    expect(updated.style.getPropertyValue("--fountain-font")).toContain(
      "Courier Prime",
    );
  });

  it("removes the visual layer when the setting is turned off", () => {
    const { parent, editor } = mount();
    editor.applySettings({
      ...DEFAULT_SETTINGS,
      fountainVisualMode: false,
    });
    const root = parent.querySelector<HTMLElement>(".cm-editor")!;
    expect(root.classList.contains("cm-fountain-visual")).toBe(false);
    expect(root.style.getPropertyValue("--fountain-column")).toBe("");
    expect(parent.querySelector(".fountain-visual-character")).toBeNull();
    expect(parent.querySelector(".fountain-line-character")).not.toBeNull();
  });
});
