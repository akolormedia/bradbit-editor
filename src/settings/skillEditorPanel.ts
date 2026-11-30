import { t, TranslationKey } from "../i18n";
import { Language, SkillDraft } from "../types";
import { renderMarkdownPreview } from "../editor/preview";
import { createIcon } from "../ui/icons";
import { createIconButton } from "../ui/iconButton";
import {
  SkillEditorFile,
  SkillEditorMode,
  SkillSaveRequest,
  SkillScope,
  buildSkillDraft,
  cloneI18n,
  slugifySkillId,
  validateDraftBasics,
  validateSupportFilePath,
} from "./skillEditor";

export interface SkillEditorOptions {
  language: Language;
  mode: SkillEditorMode;
  scope: SkillScope;
  projectAvailable: boolean;
  sourceName?: string | null;
  initialDraft: SkillDraft;
  initialFiles: SkillEditorFile[];
  originalId: string | null;
  copyFromPath: string | null;
  onCancel: () => void;
  onSave: (request: SkillSaveRequest) => Promise<void>;
}

interface FileFormState {
  path: string;
  content: string;
  isNew: boolean;
  error: TranslationKey | null;
}

export class SkillEditorPanel {
  public readonly element: HTMLElement;

  private readonly options: SkillEditorOptions;
  private readonly draft: SkillDraft;
  private files: SkillEditorFile[];
  private readonly originalPaths: Set<string>;
  private readonly removed = new Set<string>();
  private scope: SkillScope;
  private aliasesText: string;
  private i18nName: string;
  private i18nDescription: string;
  private i18nAliases: string;
  private idTouched: boolean;
  private dirty = false;
  private saving = false;
  private bodyMode: "edit" | "preview" = "edit";
  private fileForm: FileFormState | null = null;

  private readonly bodyEl: HTMLElement;
  private readonly footerEl: HTMLElement;
  private readonly idInput: HTMLInputElement;
  private readonly nameInput: HTMLInputElement;
  private readonly descriptionInput: HTMLTextAreaElement;
  private readonly aliasesInput: HTMLInputElement;
  private scopeSelect!: HTMLSelectElement;
  private readonly autoinvokeInput: HTMLInputElement;
  private readonly disableInput: HTMLInputElement;
  private readonly i18nNameInput: HTMLInputElement;
  private readonly i18nDescriptionInput: HTMLTextAreaElement;
  private readonly i18nAliasesInput: HTMLInputElement;
  private readonly bodyTextarea: HTMLTextAreaElement;
  private readonly bodyPreview: HTMLElement;
  private readonly bodyEditTab: HTMLButtonElement;
  private readonly bodyPreviewTab: HTMLButtonElement;
  private readonly filesListEl: HTMLElement;
  private readonly fileFormEl: HTMLElement;
  private readonly addFileBtn: HTMLButtonElement;
  private readonly errorBanner: HTMLElement;
  private readonly fieldErrorEl: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly discardEl: HTMLElement;

  constructor(options: SkillEditorOptions) {
    this.options = options;
    this.scope = options.scope;
    this.draft = {
      ...options.initialDraft,
      aliases: [...options.initialDraft.aliases],
      i18n: cloneI18n(options.initialDraft.i18n),
      files: [],
      removedFiles: [],
    };
    if (this.draft.disableModelInvocation) {
      this.draft.autoinvoke = false;
    }
    this.files = options.initialFiles.map((file) => ({ ...file }));
    this.originalPaths = new Set(options.initialFiles.map((file) => file.path));
    this.aliasesText = this.draft.aliases.join(", ");
    const spanish = this.draft.i18n.es;
    this.i18nName = spanish?.name ?? "";
    this.i18nDescription = spanish?.description ?? "";
    this.i18nAliases = (spanish?.aliases ?? []).join(", ");
    this.idTouched = options.mode !== "create";

    this.element = document.createElement("div");
    this.element.className = "skill-editor";
    this.element.dataset.testid = "skill-editor";

    const header = this.buildHeader();

    this.errorBanner = document.createElement("div");
    this.errorBanner.className = "error-banner skill-editor-error";
    this.errorBanner.dataset.testid = "skill-editor-error";
    this.errorBanner.hidden = true;

    this.fieldErrorEl = document.createElement("div");
    this.fieldErrorEl.className = "skill-editor-field-error";
    this.fieldErrorEl.dataset.testid = "skill-editor-field-error";
    this.fieldErrorEl.hidden = true;

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "skill-editor-body";

    const scopeField = this.buildScopeField();
    this.idInput = this.textInput(
      "skill-editor-id",
      this.draft.id,
      t(options.language, "settingsSkillEditorIdHint"),
    );
    this.idInput.oninput = () => {
      this.draft.id = this.idInput.value.trim();
      this.idTouched = true;
      this.markDirty();
    };
    this.nameInput = this.textInput(
      "skill-editor-name",
      this.draft.name,
      t(options.language, "settingsSkillEditorNamePlaceholder"),
    );
    this.nameInput.oninput = () => {
      this.draft.name = this.nameInput.value;
      if (this.options.mode === "create" && !this.idTouched) {
        this.draft.id = slugifySkillId(this.nameInput.value);
        this.idInput.value = this.draft.id;
      }
      this.markDirty();
    };
    this.descriptionInput = this.textArea(
      "skill-editor-description",
      this.draft.description,
      t(options.language, "settingsSkillEditorDescriptionPlaceholder"),
      3,
    );
    this.descriptionInput.oninput = () => {
      this.draft.description = this.descriptionInput.value;
      this.markDirty();
    };
    this.aliasesInput = this.textInput(
      "skill-editor-aliases",
      this.aliasesText,
      t(options.language, "settingsSkillEditorAliasesPlaceholder"),
    );
    this.aliasesInput.oninput = () => {
      this.aliasesText = this.aliasesInput.value;
      this.markDirty();
    };
    const autoinvokeSwitch = this.switchControl(
      "skill-editor-autoinvoke",
      this.draft.autoinvoke,
      t(options.language, "settingsSkillEditorAutoinvoke"),
    );
    this.autoinvokeInput = autoinvokeSwitch.input;
    this.autoinvokeInput.disabled = this.draft.disableModelInvocation;
    this.autoinvokeInput.onchange = () => {
      this.draft.autoinvoke = this.autoinvokeInput.checked;
      this.markDirty();
    };
    const disableSwitch = this.switchControl(
      "skill-editor-disable",
      this.draft.disableModelInvocation,
      t(options.language, "settingsSkillEditorDisable"),
    );
    this.disableInput = disableSwitch.input;
    this.disableInput.onchange = () => {
      this.draft.disableModelInvocation = this.disableInput.checked;
      if (this.disableInput.checked) {
        this.draft.autoinvoke = false;
        this.autoinvokeInput.checked = false;
      }
      this.autoinvokeInput.disabled = this.disableInput.checked;
      this.markDirty();
    };

    this.i18nNameInput = this.textInput(
      "skill-editor-i18n-name",
      this.i18nName,
      "",
    );
    this.i18nNameInput.oninput = () => {
      this.i18nName = this.i18nNameInput.value;
      this.markDirty();
    };
    this.i18nDescriptionInput = this.textArea(
      "skill-editor-i18n-description",
      this.i18nDescription,
      "",
      2,
    );
    this.i18nDescriptionInput.oninput = () => {
      this.i18nDescription = this.i18nDescriptionInput.value;
      this.markDirty();
    };
    this.i18nAliasesInput = this.textInput(
      "skill-editor-i18n-aliases",
      this.i18nAliases,
      "",
    );
    this.i18nAliasesInput.oninput = () => {
      this.i18nAliases = this.i18nAliasesInput.value;
      this.markDirty();
    };

    this.bodyTextarea = this.textArea(
      "skill-editor-body",
      this.draft.body,
      t(options.language, "settingsSkillEditorBodyPlaceholder"),
      12,
    );
    this.bodyTextarea.classList.add("skill-editor-body-textarea");
    this.bodyTextarea.setAttribute(
      "aria-label",
      t(options.language, "settingsSkillEditorBody"),
    );
    this.bodyTextarea.oninput = () => {
      this.draft.body = this.bodyTextarea.value;
      if (this.bodyMode === "preview") {
        this.renderBodyPreview();
      }
      this.markDirty();
    };
    this.bodyPreview = document.createElement("div");
    this.bodyPreview.className = "skill-editor-body-preview markdown-preview";
    this.bodyPreview.dataset.testid = "skill-editor-preview";
    this.bodyPreview.hidden = true;
    this.bodyEditTab = this.tabButton(
      "settingsSkillEditorEditTab",
      true,
      () => this.setBodyMode("edit"),
    );
    this.bodyPreviewTab = this.tabButton(
      "settingsSkillEditorPreviewTab",
      false,
      () => this.setBodyMode("preview"),
    );
    this.bodyEditTab.dataset.testid = "skill-editor-tab-edit";
    this.bodyPreviewTab.dataset.testid = "skill-editor-tab-preview";

    this.filesListEl = document.createElement("div");
    this.filesListEl.className = "skill-editor-files";
    this.filesListEl.dataset.testid = "skill-editor-files";
    this.fileFormEl = document.createElement("div");
    this.fileFormEl.className = "skill-editor-file-form";
    this.fileFormEl.dataset.testid = "skill-editor-file-form";
    this.addFileBtn = document.createElement("button");
    this.addFileBtn.type = "button";
    this.addFileBtn.className = "toolbar-btn skill-editor-add-file";
    this.addFileBtn.dataset.testid = "skill-editor-add-file";
    this.addFileBtn.append(
      createIcon("plus", 14),
      document.createTextNode(t(options.language, "settingsSkillEditorAddFile")),
    );
    this.addFileBtn.onclick = () => {
      this.fileForm = { path: "", content: "", isNew: true, error: null };
      this.renderFiles();
      this.fileFormEl
        .querySelector<HTMLInputElement>('[data-testid="skill-editor-file-path"]')
        ?.focus();
    };

    this.bodyEl.append(
      this.errorBanner,
      this.fieldErrorEl,
      scopeField,
      this.field(
        "settingsSkillEditorId",
        "settingsSkillEditorIdHint",
        this.idInput,
      ),
      this.field(
        "settingsSkillEditorName",
        "settingsSkillEditorNameHint",
        this.nameInput,
      ),
      this.field(
        "settingsSkillEditorDescription",
        "settingsSkillEditorDescriptionHint",
        this.descriptionInput,
        true,
      ),
      this.field(
        "settingsSkillEditorAliases",
        "settingsSkillEditorAliasesHint",
        this.aliasesInput,
      ),
      this.toggleRow(
        "settingsSkillEditorAutoinvoke",
        "settingsSkillEditorAutoinvokeHint",
        autoinvokeSwitch.element,
      ),
      this.toggleRow(
        "settingsSkillEditorDisable",
        "settingsSkillEditorDisableHint",
        disableSwitch.element,
      ),
      this.i18nSection(),
      this.bodySection(),
      this.filesSection(),
    );

    this.discardEl = this.buildDiscard();
    this.saveBtn = document.createElement("button");
    this.saveBtn.type = "button";
    this.saveBtn.className = "toolbar-btn primary";
    this.saveBtn.dataset.testid = "skill-editor-save";
    this.saveBtn.textContent = t(options.language, "settingsSkillEditorSave");
    this.saveBtn.onclick = () => void this.save();
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "toolbar-btn";
    cancel.dataset.testid = "skill-editor-cancel";
    cancel.textContent = t(options.language, "settingsSkillEditorCancel");
    cancel.onclick = () => this.requestCancel();

    this.footerEl = document.createElement("footer");
    this.footerEl.className = "skill-editor-footer";
    const actions = document.createElement("div");
    actions.className = "skill-editor-actions";
    actions.append(cancel, this.saveBtn);
    this.footerEl.append(this.discardEl, actions);

    this.element.append(header, this.bodyEl, this.footerEl);
    this.renderFiles();
  }

  /** Lets the modal shell ask for a guarded close (backdrop/X). */
  requestCancel(): void {
    if (this.saving) return;
    if (this.dirty) {
      this.discardEl.hidden = false;
      this.discardEl.scrollIntoView?.({ block: "nearest" });
      return;
    }
    this.options.onCancel();
  }

  private buildHeader(): HTMLElement {
    const language = this.options.language;
    const header = document.createElement("header");
    header.className = "skill-editor-header";
    const text = document.createElement("div");
    text.className = "skill-editor-header-text";
    const title = document.createElement("h3");
    title.textContent = t(
      language,
      this.options.mode === "edit"
        ? "settingsSkillEditorEditTitle"
        : this.options.mode === "duplicate"
          ? "settingsSkillEditorDuplicateTitle"
          : "settingsSkillEditorNewTitle",
    );
    text.appendChild(title);
    if (this.options.mode === "duplicate" && this.options.sourceName) {
      const hint = document.createElement("p");
      hint.className = "settings-hint";
      hint.textContent = t(language, "settingsSkillEditorDuplicateHint", {
        name: this.options.sourceName,
      });
      text.appendChild(hint);
    }
    const close = createIconButton({
      icon: "x",
      label: t(language, "close"),
      className: "skill-editor-close",
      testId: "skill-editor-close",
      onClick: () => this.requestCancel(),
    });
    header.append(text, close);
    return header;
  }

  private buildScopeField(): HTMLElement {
    const language = this.options.language;
    const wrapper = document.createElement("div");
    wrapper.className = "skill-editor-row";
    const text = document.createElement("div");
    text.className = "skill-editor-row-text";
    const label = document.createElement("div");
    label.className = "skill-editor-label";
    label.textContent = t(language, "settingsSkillEditorScope");
    const hint = document.createElement("div");
    hint.className = "settings-hint";
    hint.textContent = t(
      language,
      this.options.mode === "edit"
        ? "settingsSkillEditorScopeLocked"
        : "settingsSkillEditorScopeHint",
    );
    text.append(label, hint);

    this.scopeSelect = document.createElement("select");
    this.scopeSelect.className = "settings-select";
    this.scopeSelect.dataset.testid = "skill-editor-scope";
    this.scopeSelect.setAttribute(
      "aria-label",
      t(language, "settingsSkillEditorScope"),
    );
    for (const scope of ["global", "project"] as const) {
      const option = document.createElement("option");
      option.value = scope;
      option.textContent = t(
        language,
        scope === "global"
          ? "settingsSkillEditorScopeGlobal"
          : "settingsSkillEditorScopeProject",
      );
      option.disabled = scope === "project" && !this.options.projectAvailable;
      this.scopeSelect.appendChild(option);
    }
    this.scopeSelect.value = this.scope;
    this.scopeSelect.disabled = this.options.mode === "edit";
    this.scopeSelect.onchange = () => {
      this.scope = this.scopeSelect.value as SkillScope;
      this.markDirty();
    };

    const control = document.createElement("div");
    control.className = "skill-editor-scope-control";
    control.appendChild(this.scopeSelect);
    if (!this.options.projectAvailable && this.options.mode !== "edit") {
      const unavailable = document.createElement("span");
      unavailable.className = "settings-hint skill-editor-scope-unavailable";
      unavailable.textContent = t(
        language,
        "settingsSkillEditorScopeUnavailable",
      );
      control.appendChild(unavailable);
    }
    wrapper.append(text, control);
    return wrapper;
  }

  private field(
    labelKey: TranslationKey,
    hintKey: TranslationKey,
    control: HTMLElement,
    stack = false,
  ): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = `skill-editor-row${stack ? " stack" : ""}`;
    const text = document.createElement("div");
    text.className = "skill-editor-row-text";
    const label = document.createElement("div");
    label.className = "skill-editor-label";
    const labelText = t(this.options.language, labelKey);
    label.textContent = labelText;
    if (
      control instanceof HTMLInputElement ||
      control instanceof HTMLTextAreaElement ||
      control instanceof HTMLSelectElement
    ) {
      control.setAttribute("aria-label", labelText);
    }
    const hint = document.createElement("div");
    hint.className = "settings-hint";
    hint.textContent = t(this.options.language, hintKey);
    text.append(label, hint);
    const controlWrap = document.createElement("div");
    controlWrap.className = "skill-editor-control";
    controlWrap.appendChild(control);
    wrapper.append(text, controlWrap);
    return wrapper;
  }

  private toggleRow(
    labelKey: TranslationKey,
    hintKey: TranslationKey,
    control: HTMLElement,
  ): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "skill-editor-row";
    const text = document.createElement("div");
    text.className = "skill-editor-row-text";
    const label = document.createElement("div");
    label.className = "skill-editor-label";
    label.textContent = t(this.options.language, labelKey);
    const hint = document.createElement("div");
    hint.className = "settings-hint";
    hint.textContent = t(this.options.language, hintKey);
    text.append(label, hint);
    const controlWrap = document.createElement("div");
    controlWrap.className = "skill-editor-control";
    controlWrap.appendChild(control);
    wrapper.append(text, controlWrap);
    return wrapper;
  }

  private i18nSection(): HTMLElement {
    const language = this.options.language;
    const details = document.createElement("details");
    details.className = "skill-editor-i18n";
    details.dataset.testid = "skill-editor-i18n";
    const summary = document.createElement("summary");
    summary.textContent = t(language, "settingsSkillEditorSpanish");
    const hint = document.createElement("p");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillEditorSpanishHint");
    const grid = document.createElement("div");
    grid.className = "skill-editor-i18n-fields";
    grid.append(
      this.simpleField(
        t(language, "settingsSkillEditorSpanishName"),
        this.i18nNameInput,
      ),
      this.simpleField(
        t(language, "settingsSkillEditorSpanishDescription"),
        this.i18nDescriptionInput,
      ),
      this.simpleField(
        t(language, "settingsSkillEditorSpanishAliases"),
        this.i18nAliasesInput,
      ),
    );
    details.append(summary, hint, grid);
    return details;
  }

  private simpleField(labelText: string, control: HTMLElement): HTMLElement {
    const wrapper = document.createElement("label");
    wrapper.className = "skill-editor-simple-field";
    const label = document.createElement("span");
    label.className = "form-label";
    label.textContent = labelText;
    wrapper.append(label, control);
    return wrapper;
  }

  private bodySection(): HTMLElement {
    const language = this.options.language;
    const section = document.createElement("section");
    section.className = "skill-editor-section";
    const head = document.createElement("div");
    head.className = "skill-editor-section-head";
    const text = document.createElement("div");
    const label = document.createElement("div");
    label.className = "skill-editor-label";
    label.textContent = t(language, "settingsSkillEditorBody");
    const hint = document.createElement("div");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillEditorBodyHint");
    text.append(label, hint);
    const tabs = document.createElement("div");
    tabs.className = "skill-editor-tabs";
    tabs.setAttribute("role", "tablist");
    tabs.append(this.bodyEditTab, this.bodyPreviewTab);
    head.append(text, tabs);

    const editor = document.createElement("div");
    editor.className = "skill-editor-body-wrap";
    editor.append(this.bodyTextarea, this.bodyPreview);
    section.append(head, editor);
    return section;
  }

  private filesSection(): HTMLElement {
    const language = this.options.language;
    const section = document.createElement("section");
    section.className = "skill-editor-section";
    const head = document.createElement("div");
    head.className = "skill-editor-section-head";
    const text = document.createElement("div");
    const label = document.createElement("div");
    label.className = "skill-editor-label";
    label.textContent = t(language, "settingsSkillEditorSupportFiles");
    const hint = document.createElement("div");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillEditorSupportFilesHint");
    text.append(label, hint);
    head.append(text, this.addFileBtn);
    section.append(head, this.filesListEl, this.fileFormEl);
    return section;
  }

  private buildDiscard(): HTMLElement {
    const language = this.options.language;
    const wrapper = document.createElement("div");
    wrapper.className = "skill-editor-discard";
    wrapper.dataset.testid = "skill-editor-discard";
    wrapper.hidden = true;
    const text = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = t(language, "settingsSkillEditorDiscardTitle");
    const hint = document.createElement("p");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillEditorDiscardHint");
    text.append(title, hint);
    const actions = document.createElement("div");
    actions.className = "skill-editor-discard-actions";
    const keep = document.createElement("button");
    keep.type = "button";
    keep.className = "toolbar-btn";
    keep.dataset.testid = "skill-editor-keep";
    keep.textContent = t(language, "settingsSkillEditorKeepEditing");
    keep.onclick = () => {
      wrapper.hidden = true;
    };
    const discard = document.createElement("button");
    discard.type = "button";
    discard.className = "toolbar-btn danger";
    discard.dataset.testid = "skill-editor-discard-confirm";
    discard.textContent = t(language, "settingsSkillEditorDiscard");
    discard.onclick = () => this.options.onCancel();
    actions.append(keep, discard);
    wrapper.append(text, actions);
    return wrapper;
  }

  private textInput(
    testId: string,
    value: string,
    placeholder: string,
  ): HTMLInputElement {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "text-input";
    input.dataset.testid = testId;
    input.value = value;
    input.placeholder = placeholder;
    input.autocomplete = "off";
    input.spellcheck = false;
    return input;
  }

  private textArea(
    testId: string,
    value: string,
    placeholder: string,
    rows: number,
  ): HTMLTextAreaElement {
    const textarea = document.createElement("textarea");
    textarea.className = "text-input";
    textarea.dataset.testid = testId;
    textarea.value = value;
    textarea.placeholder = placeholder;
    textarea.rows = rows;
    textarea.spellcheck = false;
    return textarea;
  }

  private switchControl(
    testId: string,
    checked: boolean,
    label: string,
  ): { element: HTMLElement; input: HTMLInputElement } {
    const wrapper = document.createElement("label");
    wrapper.className = "settings-switch";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.testid = testId;
    input.checked = checked;
    input.setAttribute("aria-label", label);
    const track = document.createElement("span");
    track.className = "settings-switch-track";
    wrapper.append(input, track);
    return { element: wrapper, input };
  }

  private tabButton(
    labelKey: TranslationKey,
    active: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "skill-editor-tab";
    button.setAttribute("role", "tab");
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
    button.textContent = t(this.options.language, labelKey);
    button.onclick = onClick;
    return button;
  }

  private setBodyMode(mode: "edit" | "preview"): void {
    this.bodyMode = mode;
    this.bodyTextarea.hidden = mode === "preview";
    this.bodyPreview.hidden = mode === "edit";
    this.bodyEditTab.classList.toggle("active", mode === "edit");
    this.bodyPreviewTab.classList.toggle("active", mode === "preview");
    this.bodyEditTab.setAttribute(
      "aria-selected",
      mode === "edit" ? "true" : "false",
    );
    this.bodyPreviewTab.setAttribute(
      "aria-selected",
      mode === "preview" ? "true" : "false",
    );
    if (mode === "preview") {
      this.renderBodyPreview();
    }
  }

  private renderBodyPreview(): void {
    this.bodyPreview.innerHTML = this.draft.body.trim()
      ? renderMarkdownPreview(this.draft.body)
      : `<p class="settings-hint">${t(
          this.options.language,
          "settingsSkillEditorBodyEmpty",
        )}</p>`;
  }

  private markDirty(): void {
    this.dirty = true;
    this.fieldErrorEl.hidden = true;
    this.errorBanner.hidden = true;
  }

  private renderFiles(): void {
    const language = this.options.language;
    this.filesListEl.replaceChildren();
    const visible = this.files.filter((file) => !this.removed.has(file.path));
    if (visible.length === 0) {
      const empty = document.createElement("p");
      empty.className = "settings-hint";
      empty.textContent = t(language, "settingsSkillEditorNoFiles");
      this.filesListEl.appendChild(empty);
    } else {
      for (const file of visible) {
        this.filesListEl.appendChild(this.fileRow(file));
      }
    }
    this.renderFileForm();
    this.syncActions();
  }

  private syncActions(): void {
    this.addFileBtn.disabled = Boolean(this.fileForm) || this.saving;
    this.saveBtn.disabled = this.saving || Boolean(this.fileForm);
  }

  private fileRow(file: SkillEditorFile): HTMLElement {
    const language = this.options.language;
    const row = document.createElement("div");
    row.className = "skill-editor-file";
    row.dataset.testid = `skill-editor-file-${file.path}`;
    const info = document.createElement("div");
    info.className = "skill-editor-file-info";
    const path = document.createElement("code");
    path.textContent = file.path;
    const meta = document.createElement("span");
    meta.className = "settings-hint";
    meta.textContent = file.editable
      ? formatBytes(file.size)
      : t(language, "settingsSkillEditorFileNotEditable");
    meta.title = file.error ?? "";
    info.append(path, meta);
    const actions = document.createElement("div");
    actions.className = "skill-editor-file-actions";
    if (file.editable) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "versions-link-btn";
      edit.dataset.testid = `skill-editor-file-edit-${file.path}`;
      edit.textContent = t(language, "settingsSkillEditorEditFile");
      edit.onclick = () => {
        this.fileForm = {
          path: file.path,
          content: file.content,
          isNew: false,
          error: null,
        };
        this.renderFiles();
        this.fileFormEl
          .querySelector<HTMLTextAreaElement>(
            '[data-testid="skill-editor-file-content"]',
          )
          ?.focus();
      };
      actions.appendChild(edit);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "versions-link-btn skill-editor-remove";
    remove.dataset.testid = `skill-editor-file-remove-${file.path}`;
    remove.textContent = t(language, "settingsSkillEditorRemoveFile");
    remove.onclick = () => {
      if (this.originalPaths.has(file.path)) {
        this.removed.add(file.path);
      }
      this.files = this.files.filter((item) => item.path !== file.path);
      if (this.fileForm?.path === file.path) this.fileForm = null;
      this.markDirty();
      this.renderFiles();
    };
    actions.appendChild(remove);
    row.append(info, actions);
    return row;
  }

  private renderFileForm(): void {
    this.fileFormEl.replaceChildren();
    if (!this.fileForm) return;
    const language = this.options.language;
    const form = this.fileForm;
    const title = document.createElement("div");
    title.className = "skill-editor-file-form-title";
    title.textContent = t(
      language,
      form.isNew
        ? "settingsSkillEditorNewFile"
        : "settingsSkillEditorEditingFile",
    );
    this.fileFormEl.appendChild(title);

    let pathInput: HTMLInputElement | null = null;
    if (form.isNew) {
      pathInput = this.textInput(
        "skill-editor-file-path",
        form.path,
        t(language, "settingsSkillEditorFilePathHint"),
      );
      pathInput.oninput = () => {
        form.path = pathInput!.value;
        form.error = null;
        this.markDirty();
      };
      this.fileFormEl.appendChild(
        this.simpleField(t(language, "settingsSkillEditorFilePath"), pathInput),
      );
    } else {
      const path = document.createElement("code");
      path.className = "skill-editor-file-path";
      path.textContent = form.path;
      this.fileFormEl.appendChild(path);
    }

    const content = this.textArea(
      "skill-editor-file-content",
      form.content,
      t(language, "settingsSkillEditorFileContent"),
      7,
    );
    content.classList.add("skill-editor-file-textarea");
    content.oninput = () => {
      form.content = content.value;
      form.error = null;
      this.markDirty();
    };
    this.fileFormEl.appendChild(
      this.simpleField(t(language, "settingsSkillEditorFileContent"), content),
    );

    if (form.error) {
      const error = document.createElement("div");
      error.className = "skill-editor-file-error";
      error.dataset.testid = "skill-editor-file-error";
      error.textContent = t(language, form.error);
      this.fileFormEl.appendChild(error);
    }

    const actions = document.createElement("div");
    actions.className = "skill-editor-file-form-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "toolbar-btn";
    cancel.dataset.testid = "skill-editor-file-cancel";
    cancel.textContent = t(language, "settingsSkillEditorCancelFile");
    cancel.onclick = () => {
      this.fileForm = null;
      this.renderFiles();
    };
    const save = document.createElement("button");
    save.type = "button";
    save.className = "toolbar-btn primary";
    save.dataset.testid = "skill-editor-file-save";
    save.textContent = t(language, "settingsSkillEditorSaveFile");
    save.onclick = () => {
      const path = form.isNew ? form.path.trim() : form.path;
      if (form.isNew) {
        const error = validateSupportFilePath(
          path,
          this.files.map((file) => file.path),
        );
        if (error) {
          form.error = error;
          this.renderFileForm();
          return;
        }
      }
      if (form.isNew) {
        this.removed.delete(path);
        this.files.push({
          path,
          content: form.content,
          originalContent: null,
          editable: true,
          size: form.content.length,
          error: null,
        });
      } else {
        const file = this.files.find((item) => item.path === form.path);
        if (file) {
          file.content = form.content;
          file.size = form.content.length;
        }
      }
      this.fileForm = null;
      this.markDirty();
      this.renderFiles();
    };
    actions.append(cancel, save);
    this.fileFormEl.append(actions);
    this.fileFormEl.dataset.testid = "skill-editor-file-form";
  }

  private async save(): Promise<void> {
    if (this.saving) return;
    const error = validateDraftBasics(this.draft);
    if (error) {
      this.fieldErrorEl.textContent = t(this.options.language, error);
      this.fieldErrorEl.hidden = false;
      this.fieldErrorEl.scrollIntoView?.({ block: "nearest" });
      if (error === "settingsSkillEditorErrorId") {
        this.idInput.focus();
      } else if (error === "settingsSkillEditorErrorName") {
        this.nameInput.focus();
      } else {
        this.descriptionInput.focus();
      }
      return;
    }

    const i18n = cloneI18n(this.draft.i18n);
    const spanishName = this.i18nName.trim();
    const spanishDescription = this.i18nDescription.trim();
    const spanishAliases = parseAliases(this.i18nAliases);
    if (spanishName || spanishDescription || spanishAliases.length > 0) {
      i18n.es = {
        name: spanishName || undefined,
        description: spanishDescription || undefined,
        aliases: spanishAliases,
      };
    } else {
      delete i18n.es;
    }

    const draft = buildSkillDraft(
      {
        ...this.draft,
        aliases: parseAliases(this.aliasesText),
        i18n,
        body: this.bodyTextarea.value,
      },
      this.files,
      this.removed,
    );

    this.saving = true;
    this.saveBtn.disabled = true;
    this.syncActions();
    this.saveBtn.textContent = t(
      this.options.language,
      "settingsSkillEditorSaving",
    );
    this.errorBanner.hidden = true;
    try {
      await this.options.onSave({
        scope: this.scope,
        originalId:
          this.options.mode === "edit" ? this.options.originalId : null,
        copyFromPath:
          this.options.mode === "duplicate"
            ? this.options.copyFromPath
            : null,
        draft,
      });
    } catch (saveError) {
      this.saving = false;
      this.saveBtn.disabled = false;
      this.syncActions();
      this.saveBtn.textContent = t(
        this.options.language,
        "settingsSkillEditorSave",
      );
      this.errorBanner.textContent = `${t(
        this.options.language,
        "settingsSkillEditorSaveError",
      )} ${saveError instanceof Error ? saveError.message : String(saveError)}`;
      this.errorBanner.hidden = false;
      this.errorBanner.scrollIntoView?.({ block: "nearest" });
    }
  }
}

function parseAliases(value: string): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const item of value.split(",")) {
    const alias = item.trim();
    if (!alias) continue;
    const key = alias.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    aliases.push(alias);
  }
  return aliases;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  return `${(size / 1024).toFixed(1)} KB`;
}
