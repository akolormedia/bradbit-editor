// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";

Object.defineProperty(navigator, "platform", {
  configurable: true,
  value: "MacIntel",
});

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    }) as unknown as DOMRectList;
}

const { runScopeHandlers } = await import("@codemirror/view");
const { BradbitCodeMirror } = await import("./codemirror");
const { DEFAULT_SETTINGS } = await import("../workspace/state");

function mount(): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const editor = new BradbitCodeMirror(parent, DEFAULT_SETTINGS, {
    onContentChange: () => undefined,
    onCursorChange: () => undefined,
    onSaveShortcut: () => undefined,
  });
  editor.openDocument(
    "script/test.fountain",
    "INT. CASA\n\nUno dos tres\nCuarta línea\nQuinta línea\n",
    DEFAULT_SETTINGS,
  );
  const view = (editor as unknown as { view: EditorView }).view;
  if (!view) throw new Error("Editor view was not created");
  view.focus();
  return view;
}

function press(
  view: EditorView,
  key: string,
  modifiers: KeyboardEventInit = {},
): boolean {
  const code = /^[a-z]$/i.test(key)
    ? `Key${key.toUpperCase()}`
    : key;
  return runScopeHandlers(
    view,
    new KeyboardEvent("keydown", {
      key,
      code,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    }),
    "editor",
  );
}

function place(view: EditorView, position: number): void {
  view.dispatch({ selection: { anchor: position } });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("editor keyboard navigation (T-3.17.2)", () => {
  it("moves by line with Cmd+Arrow and by word with Option+Arrow", () => {
    const view = mount();
    const line = view.state.doc.line(4);
    const wordStart = line.from + line.text.indexOf("línea");
    place(view, wordStart + 2);

    expect(press(view, "ArrowLeft", { metaKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(line.from);

    expect(press(view, "ArrowRight", { metaKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(line.to);

    place(view, wordStart + 2);
    expect(press(view, "ArrowLeft", { altKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(wordStart);

    expect(press(view, "ArrowRight", { altKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(line.to);
  });

  it("extends to line and document boundaries with Cmd+Shift+Arrow", () => {
    const view = mount();
    const line = view.state.doc.line(4);
    place(view, line.from);

    expect(
      press(view, "ArrowRight", { metaKey: true, shiftKey: true }),
    ).toBe(true);
    expect(view.state.selection.main.from).toBe(line.from);
    expect(view.state.selection.main.to).toBe(line.to);

    place(view, line.from);
    expect(
      press(view, "ArrowDown", { metaKey: true, shiftKey: true }),
    ).toBe(true);
    expect(view.state.selection.main.from).toBe(line.from);
    expect(view.state.selection.main.to).toBe(view.state.doc.length);
  });

  it("jumps to the document start and end with Cmd+ArrowUp/Down", () => {
    const view = mount();
    place(view, view.state.doc.line(3).from + 2);

    expect(press(view, "ArrowUp", { metaKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(0);

    expect(press(view, "ArrowDown", { metaKey: true })).toBe(true);
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
  });

  it("extends by character and by word with Shift", () => {
    const view = mount();
    const line = view.state.doc.line(4);
    const wordStart = line.from + line.text.indexOf("línea");
    place(view, wordStart);

    expect(press(view, "ArrowRight", { shiftKey: true })).toBe(true);
    expect(view.state.selection.main.from).toBe(wordStart);
    expect(view.state.selection.main.to).toBe(wordStart + 1);

    place(view, wordStart);
    expect(
      press(view, "ArrowRight", { shiftKey: true, altKey: true }),
    ).toBe(true);
    expect(view.state.selection.main.from).toBe(wordStart);
    expect(view.state.selection.main.to).toBe(line.to);
  });

  it("moves to line boundaries with Home/End", () => {
    const view = mount();
    const line = view.state.doc.line(4);
    place(view, line.from + 3);

    expect(press(view, "Home")).toBe(true);
    expect(view.state.selection.main.head).toBe(line.from);

    expect(press(view, "End")).toBe(true);
    expect(view.state.selection.main.head).toBe(line.to);

    place(view, line.from + 3);
    expect(press(view, "Home", { shiftKey: true })).toBe(true);
    expect(view.state.selection.main.from).toBe(line.from);
    expect(view.state.selection.main.to).toBe(line.from + 3);
  });

  it("selects all with Cmd+A and moves by page", () => {
    const view = mount();
    place(view, 2);

    expect(press(view, "a", { metaKey: true })).toBe(true);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(view.state.doc.length);

    place(view, 0);
    expect(press(view, "PageDown")).toBe(true);
    expect(view.state.selection.main.head).toBeGreaterThan(0);
  });

  it("keeps undo and redo on the platform shortcuts", () => {
    const view = mount();
    const before = view.state.doc.toString();
    view.dispatch({
      changes: { from: 0, insert: "Nueva línea\n" },
      userEvent: "input",
    });
    expect(view.state.doc.toString()).not.toBe(before);

    expect(press(view, "z", { metaKey: true })).toBe(true);
    expect(view.state.doc.toString()).toBe(before);

    expect(press(view, "z", { metaKey: true, shiftKey: true })).toBe(true);
    expect(view.state.doc.toString()).not.toBe(before);
  });
});
