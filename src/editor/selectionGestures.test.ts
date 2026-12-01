// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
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

function mount() {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const editor = new BradbitCodeMirror(parent, DEFAULT_SETTINGS, {
    onContentChange: () => undefined,
    onCursorChange: () => undefined,
    onSaveShortcut: () => undefined,
  });
  editor.openDocument(
    "script/test.fountain",
    "INT. CASA\n\nANA\nHola.\n\nAcción.\n\nOtra acción.\n",
    DEFAULT_SETTINGS,
  );
  const view = (editor as unknown as { view: EditorView }).view;
  return { parent, view };
}

function lineNumberTarget(view: EditorView) {
  const gutter = document.createElement("div");
  gutter.className = "cm-lineNumbers";
  const element = document.createElement("div");
  element.className = "cm-gutterElement";
  const target = document.createElement("span");
  element.appendChild(target);
  gutter.appendChild(element);
  view.scrollDOM.appendChild(gutter);
  return target;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("editor pointer selection (T-3.17.1)", () => {
  it("selects the whole logical line when its line number is clicked", () => {
    const { view } = mount();
    expect(view).toBeTruthy();
    const line = view.state.doc.line(6);
    vi.spyOn(view, "posAtCoords").mockReturnValue(line.from + 2);
    const target = lineNumberTarget(view);

    target.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        button: 0,
        detail: 1,
      }),
    );

    expect(view.state.selection.main.from).toBe(line.from);
    expect(view.state.selection.main.to).toBe(line.to);
  });

  it("does not collapse a word selection after a double click", () => {
    const { view } = mount();
    const position = view.state.doc.line(4).from + 1;
    vi.spyOn(view, "posAtCoords").mockReturnValue(position);
    const word = view.state.wordAt(position)!;
    const mouse = (type: string, detail: number) =>
      new MouseEvent(type, {
        bubbles: true,
        button: 0,
        detail,
        clientX: 10,
        clientY: 10,
      });

    view.contentDOM.dispatchEvent(mouse("mousedown", 1));
    view.contentDOM.dispatchEvent(mouse("mouseup", 1));
    view.contentDOM.dispatchEvent(mouse("mousedown", 2));
    view.dispatch({ selection: { anchor: word.from, head: word.to } });
    document.dispatchEvent(new Event("selectionchange"));

    expect(view.state.selection.main.from).toBe(word.from);
    expect(view.state.selection.main.to).toBe(word.to);
  });

  it("extends the selection when Shift-clicking a line number", () => {
    const { view } = mount();
    const anchorLine = view.state.doc.line(6);
    view.dispatch({
      selection: { anchor: anchorLine.from },
    });
    const line = view.state.doc.line(8);
    vi.spyOn(view, "posAtCoords").mockReturnValue(line.from);
    const target = lineNumberTarget(view);

    target.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        button: 0,
        detail: 1,
        shiftKey: true,
      }),
    );

    expect(view.state.selection.main.from).toBe(anchorLine.from);
    expect(view.state.selection.main.to).toBe(line.to);
  });
});
