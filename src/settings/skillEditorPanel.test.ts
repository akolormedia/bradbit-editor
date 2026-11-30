// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillEditData, SkillInfo } from "../types";
import {
  SkillSaveRequest,
  draftFromEditData,
  duplicateDraftFrom,
  editorFilesFrom,
  emptySkillDraft,
} from "./skillEditor";
import { SkillEditorOptions, SkillEditorPanel } from "./skillEditorPanel";

function skill(overrides: Partial<SkillInfo> = {}): SkillInfo {
  return {
    id: "review",
    name: "Review",
    description: "Review a draft",
    aliases: ["check"],
    i18n: {
      es: {
        name: "Revisión",
        description: "Revisa un borrador",
        aliases: ["revisar"],
      },
    },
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
    info: skill(),
    body: "# Review\n\nCheck the draft.\n",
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

function options(
  overrides: Partial<SkillEditorOptions> = {},
): SkillEditorOptions {
  return {
    language: "es",
    mode: "create",
    scope: "global",
    projectAvailable: true,
    sourceName: null,
    initialDraft: emptySkillDraft(),
    initialFiles: [],
    originalId: null,
    copyFromPath: null,
    onCancel: vi.fn(),
    onSave: vi.fn(async () => undefined),
    ...overrides,
  };
}

function mount(opts: SkillEditorOptions = options()): SkillEditorPanel {
  const panel = new SkillEditorPanel(opts);
  document.body.appendChild(panel.element);
  return panel;
}

function query<T extends Element>(panel: SkillEditorPanel, testId: string): T {
  return panel.element.querySelector<T>(`[data-testid="${testId}"]`)!;
}

function setValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function setChecked(element: HTMLInputElement, checked: boolean): void {
  element.checked = checked;
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("skill editor panel (T-3.15.3)", () => {
  it("creates a skill and derives the ID from the name", async () => {
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(options({ onSave }));
    const id = query<HTMLInputElement>(panel, "skill-editor-id");
    const name = query<HTMLInputElement>(panel, "skill-editor-name");
    const description = query<HTMLTextAreaElement>(
      panel,
      "skill-editor-description",
    );
    const body = query<HTMLTextAreaElement>(panel, "skill-editor-body");

    setValue(name, "Revisión de borrador");
    expect(id.value).toBe("revision-de-borrador");
    setValue(description, "Revisa un borrador.");
    setValue(body, "# Review\n\nCheck the draft.");
    query<HTMLButtonElement>(panel, "skill-editor-save").click();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const request = onSave.mock.calls[0]![0];
    expect(request.scope).toBe("global");
    expect(request.originalId).toBeNull();
    expect(request.copyFromPath).toBeNull();
    expect(request.draft).toMatchObject({
      id: "revision-de-borrador",
      name: "Revisión de borrador",
      description: "Revisa un borrador.",
      body: "# Review\n\nCheck the draft.",
      aliases: [],
      autoinvoke: true,
      disableModelInvocation: false,
      files: [],
      removedFiles: [],
    });
  });

  it("validates the required fields before saving", () => {
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(options({ onSave }));
    query<HTMLButtonElement>(panel, "skill-editor-save").click();
    expect(onSave).not.toHaveBeenCalled();
    expect(query<HTMLElement>(panel, "skill-editor-field-error").textContent).toContain(
      "El ID debe usar kebab-case",
    );

    setValue(query(panel, "skill-editor-id"), "review-draft");
    setValue(query(panel, "skill-editor-name"), "Review");
    query<HTMLButtonElement>(panel, "skill-editor-save").click();
    expect(onSave).not.toHaveBeenCalled();
    expect(query<HTMLElement>(panel, "skill-editor-field-error").textContent).toContain(
      "La descripción es obligatoria",
    );
  });

  it("edits fields, i18n, files and removed files", async () => {
    const data = editData();
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(
      options({
        mode: "edit",
        scope: "global",
        initialDraft: draftFromEditData(data),
        initialFiles: editorFilesFrom(data),
        originalId: "review",
        onSave,
      }),
    );
    expect(query<HTMLSelectElement>(panel, "skill-editor-scope").disabled).toBe(
      true,
    );

    setValue(
      query(panel, "skill-editor-i18n-name"),
      "Revisión editada",
    );
    setValue(query(panel, "skill-editor-body"), "Updated body\n");
    setChecked(
      query<HTMLInputElement>(panel, "skill-editor-disable"),
      true,
    );
    expect(
      query(panel, "skill-editor-file-edit-images/cover.png"),
      ).toBeNull();

    query<HTMLButtonElement>(
      panel,
      "skill-editor-file-edit-references/policy.md",
    ).click();
    setValue(
      query(panel, "skill-editor-file-content"),
      "Updated policy\n",
    );
    query<HTMLButtonElement>(panel, "skill-editor-file-save").click();
    query<HTMLButtonElement>(
      panel,
      "skill-editor-file-remove-images/cover.png",
    ).click();
    query<HTMLButtonElement>(panel, "skill-editor-save").click();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const request = onSave.mock.calls[0]![0];
    expect(request.originalId).toBe("review");
    expect(request.copyFromPath).toBeNull();
    expect(request.draft.body).toBe("Updated body\n");
    expect(request.draft.disableModelInvocation).toBe(true);
    expect(request.draft.autoinvoke).toBe(false);
    expect(request.draft.i18n.es?.name).toBe("Revisión editada");
    expect(request.draft.files).toEqual([
      { path: "references/policy.md", content: "Updated policy\n" },
    ]);
    expect(request.draft.removedFiles).toEqual(["images/cover.png"]);
  });

  it("clears the Spanish localization when all its fields are emptied", async () => {
    const data = editData();
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(
      options({
        mode: "edit",
        initialDraft: draftFromEditData(data),
        initialFiles: editorFilesFrom(data),
        originalId: "review",
        onSave,
      }),
    );
    setValue(query(panel, "skill-editor-i18n-name"), "");
    setValue(query(panel, "skill-editor-i18n-description"), "");
    setValue(query(panel, "skill-editor-i18n-aliases"), "");
    query<HTMLButtonElement>(panel, "skill-editor-save").click();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0]![0].draft.i18n.es).toBeUndefined();
  });

  it("adds support files and rejects duplicate paths", async () => {
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(
      options({
        initialDraft: {
          ...emptySkillDraft(),
          id: "review",
          name: "Review",
          description: "Review a draft",
        },
        onSave,
      }),
    );

    query<HTMLButtonElement>(panel, "skill-editor-add-file").click();
    const path = query<HTMLInputElement>(panel, "skill-editor-file-path");
    setValue(path, "../outside.md");
    query<HTMLButtonElement>(panel, "skill-editor-file-save").click();
    expect(query<HTMLElement>(panel, "skill-editor-file-error").textContent).toContain(
      "Usa una ruta relativa",
    );

    setValue(path, "references/checklist.md");
    setValue(query(panel, "skill-editor-file-content"), "Check continuity\n");
    query<HTMLButtonElement>(panel, "skill-editor-file-save").click();
    expect(
      panel.element.querySelector('[data-testid="skill-editor-file-form"]')
        ?.textContent,
    ).toBe("");

    query<HTMLButtonElement>(panel, "skill-editor-add-file").click();
    setValue(
      query(panel, "skill-editor-file-path"),
      "references/checklist.md",
    );
    query<HTMLButtonElement>(panel, "skill-editor-file-save").click();
    expect(query<HTMLElement>(panel, "skill-editor-file-error").textContent).toContain(
      "Ya existe un archivo",
    );

    query<HTMLButtonElement>(panel, "skill-editor-file-cancel").click();
    query<HTMLButtonElement>(panel, "skill-editor-save").click();
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0]![0].draft.files).toEqual([
      { path: "references/checklist.md", content: "Check continuity\n" },
    ]);
  });

  it("duplicates a skill into the chosen scope", async () => {
    const data = editData();
    const draft = duplicateDraftFrom(data, [skill()], "project", "es");
    const onSave = vi.fn(async (_request: SkillSaveRequest) => undefined);
    const panel = mount(
      options({
        mode: "duplicate",
        scope: "project",
        initialDraft: draft,
        initialFiles: editorFilesFrom(data),
        copyFromPath: data.info.path,
        sourceName: data.info.name,
        onSave,
      }),
    );

    expect(
      query<HTMLInputElement>(panel, "skill-editor-id").value,
    ).toBe("review-copy");
    expect(panel.element.textContent).toContain(
      "Se copiará «Review» con sus archivos de apoyo.",
    );
    expect(query<HTMLSelectElement>(panel, "skill-editor-scope").value).toBe(
      "project",
    );

    query<HTMLButtonElement>(panel, "skill-editor-save").click();
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const request = onSave.mock.calls[0]![0];
    expect(request.originalId).toBeNull();
    expect(request.copyFromPath).toBe("/skills/review/SKILL.md");
    expect(request.scope).toBe("project");
    expect(request.draft.id).toBe("review-copy");
    expect(request.draft.files).toEqual([]);
  });

  it("asks before discarding unsaved changes", () => {
    const onCancel = vi.fn();
    const panel = mount(options({ onCancel }));
    setValue(
      query(panel, "skill-editor-name"),
      "Unsaved",
    );
    query<HTMLButtonElement>(panel, "skill-editor-cancel").click();
    expect(onCancel).not.toHaveBeenCalled();
    expect(query<HTMLElement>(panel, "skill-editor-discard").hidden).toBe(false);

    query<HTMLButtonElement>(panel, "skill-editor-keep").click();
    expect(query<HTMLElement>(panel, "skill-editor-discard").hidden).toBe(true);

    query<HTMLButtonElement>(panel, "skill-editor-close").click();
    query<HTMLButtonElement>(panel, "skill-editor-discard-confirm").click();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("cancels immediately when there are no changes", () => {
    const onCancel = vi.fn();
    const panel = mount(options({ onCancel }));
    query<HTMLButtonElement>(panel, "skill-editor-cancel").click();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("shows backend errors and re-enables saving", async () => {
    const onSave = vi.fn(async (_request: SkillSaveRequest) => {
      throw new Error("A skill with the ID 'review' already exists");
    });
    const panel = mount(
      options({
        initialDraft: {
          ...emptySkillDraft(),
          id: "review",
          name: "Review",
          description: "Review a draft",
        },
        onSave,
      }),
    );
    const save = query<HTMLButtonElement>(panel, "skill-editor-save");
    save.click();
    await vi.waitFor(() =>
      expect(query<HTMLElement>(panel, "skill-editor-error").hidden).toBe(false),
    );
    expect(query<HTMLElement>(panel, "skill-editor-error").textContent).toContain(
      "already exists",
    );
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe("Guardar skill");
  });

  it("previews the Markdown body", () => {
    const panel = mount(
      options({
        initialDraft: {
          ...emptySkillDraft(),
          id: "review",
          name: "Review",
          description: "Review a draft",
          body: "# Review\n\nCheck.",
        },
      }),
    );
    query<HTMLButtonElement>(panel, "skill-editor-tab-preview").click();
    expect(query<HTMLElement>(panel, "skill-editor-body").hidden).toBe(true);
    const preview = query<HTMLElement>(panel, "skill-editor-preview");
    expect(preview.hidden).toBe(false);
    expect(preview.querySelector("h1")?.textContent).toBe("Review");
  });

  it("disables project scope when no folder is open", () => {
    const panel = mount(options({ projectAvailable: false }));
    const project = query<HTMLSelectElement>(
      panel,
      "skill-editor-scope",
    ).querySelectorAll("option")[1];
    expect(project.disabled).toBe(true);
    expect(panel.element.textContent).toContain(
      "Abre una carpeta para guardar skills en el proyecto.",
    );
  });
});
