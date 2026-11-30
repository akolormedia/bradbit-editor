import { t } from "../i18n";
import {
  Language,
  SkillImportPreview,
  SkillImportRequest,
  SkillImportStrategy,
  SkillInfo,
} from "../types";
import { createIcon } from "../ui/icons";
import { createIconButton } from "../ui/iconButton";
import { SkillScope } from "./skillEditor";
import {
  canReplaceConflict,
  formatTransferBytes,
  importConflict,
  uniqueImportId,
  validImportId,
} from "./skillTransfer";

export interface SkillImportPanelOptions {
  language: Language;
  projectAvailable: boolean;
  skills: SkillInfo[];
  preset: SkillInfo | null;
  onCancel: () => void;
  pickFolder: () => Promise<string | null>;
  pickZip: () => Promise<string | null>;
  analyze: (source: string) => Promise<SkillImportPreview>;
  importSkill: (request: SkillImportRequest) => Promise<SkillInfo>;
  onImported: (skill: SkillInfo) => void;
}

type ImportStatus = "choose" | "analyzing" | "preview";

export class SkillImportPanel {
  public readonly element: HTMLElement;

  private readonly options: SkillImportPanelOptions;
  private status: ImportStatus = "choose";
  private source: string | null = null;
  private preview: SkillImportPreview | null = null;
  private scope: SkillScope;
  private id = "";
  private strategy: SkillImportStrategy = "skip";
  private renamed = false;
  private trustConfirmed = false;
  private importing = false;
  private error = "";
  private errorAction: "read" | "install" = "read";
  private readonly bodyEl: HTMLElement;
  private readonly footerEl: HTMLElement;
  private idInput: HTMLInputElement | null = null;
  private idErrorEl: HTMLElement | null = null;
  private scopeSelect: HTMLSelectElement | null = null;

  constructor(options: SkillImportPanelOptions) {
    this.options = options;
    this.scope = options.preset
      ? options.preset.scope
      : options.projectAvailable
        ? "project"
        : "global";
    this.element = document.createElement("div");
    this.element.className = "skill-import";
    this.element.dataset.testid = "skill-import";

    const header = document.createElement("header");
    header.className = "skill-import-header";
    const text = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = t(
      options.language,
      options.preset
        ? "settingsSkillUpdateTitle"
        : "settingsSkillImportTitle",
    );
    text.appendChild(title);
    if (options.preset) {
      const hint = document.createElement("p");
      hint.className = "settings-hint";
      hint.textContent = t(
        options.language,
        "settingsSkillImportUpdatingHint",
        { name: options.preset.name },
      );
      text.appendChild(hint);
    }
    const close = createIconButton({
      icon: "x",
      label: t(options.language, "close"),
      className: "skill-import-close",
      testId: "skill-import-close",
      onClick: () => this.requestCancel(),
    });
    header.append(text, close);

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "skill-import-body";
    this.footerEl = document.createElement("footer");
    this.footerEl.className = "skill-import-footer";

    this.element.append(header, this.bodyEl, this.footerEl);
    this.render();
  }

  requestCancel(): void {
    if (this.importing) return;
    this.options.onCancel();
  }

  private render(): void {
    this.bodyEl.replaceChildren();
    this.footerEl.replaceChildren();
    if (this.status === "choose") {
      this.renderChoose();
    } else if (this.status === "analyzing") {
      this.renderAnalyzing();
    } else {
      this.renderPreview();
    }
  }

  private renderChoose(): void {
    const language = this.options.language;
    const hint = document.createElement("p");
    hint.className = "settings-hint skill-import-hint";
    hint.textContent = t(language, "settingsSkillImportHint");

    const choices = document.createElement("div");
    choices.className = "skill-import-choices";
    const folder = this.choiceButton(
      "folder",
      "settingsSkillImportFolder",
      "settingsSkillImportFolderHint",
      () => void this.chooseSource("folder"),
    );
    const zip = this.choiceButton(
      "zip",
      "settingsSkillImportZip",
      "settingsSkillImportZipHint",
      () => void this.chooseSource("zip"),
    );
    choices.append(folder, zip);

    this.bodyEl.append(hint, choices);
    if (this.error) {
      this.bodyEl.appendChild(this.errorBanner(this.error));
    }

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "toolbar-btn";
    cancel.dataset.testid = "skill-import-cancel";
    cancel.textContent = t(language, "cancel");
    cancel.onclick = () => this.options.onCancel();
    this.footerEl.appendChild(cancel);
  }

  private choiceButton(
    kind: "folder" | "zip",
    labelKey:
      | "settingsSkillImportFolder"
      | "settingsSkillImportZip",
    hintKey:
      | "settingsSkillImportFolderHint"
      | "settingsSkillImportZipHint",
    onClick: () => void,
  ): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "skill-import-choice";
    button.dataset.testid = `skill-import-${kind}`;
    const icon = kind === "folder" ? "folder-open" : "file";
    button.appendChild(createIcon(icon, 22));
    const title = document.createElement("strong");
    title.textContent = t(this.options.language, labelKey);
    const hint = document.createElement("span");
    hint.className = "settings-hint";
    hint.textContent = t(this.options.language, hintKey);
    button.append(title, hint);
    button.onclick = onClick;
    return button;
  }

  private renderAnalyzing(): void {
    const language = this.options.language;
    const box = document.createElement("div");
    box.className = "skill-import-analyzing";
    box.dataset.testid = "skill-import-analyzing";
    box.appendChild(createIcon("refresh-cw", 18));
    const text = document.createElement("span");
    text.textContent = t(language, "settingsSkillImportAnalyzing");
    box.appendChild(text);
    this.bodyEl.appendChild(box);

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "toolbar-btn";
    cancel.disabled = true;
    cancel.textContent = t(language, "cancel");
    this.footerEl.appendChild(cancel);
  }

  private renderPreview(): void {
    const preview = this.preview;
    if (!preview) return;
    const language = this.options.language;

    const summary = document.createElement("div");
    summary.className = "skill-import-summary";
    const kind = document.createElement("span");
    kind.className = `skill-import-kind ${preview.sourceKind}`;
    kind.textContent = t(
      language,
      preview.sourceKind === "folder"
        ? "settingsSkillImportSourceFolder"
        : "settingsSkillImportSourceZip",
    );
    const source = document.createElement("code");
    source.className = "skill-import-source";
    source.title = preview.source;
    source.textContent = preview.source;
    const heading = document.createElement("div");
    heading.className = "skill-import-summary-head";
    heading.append(kind, source);
    const name = document.createElement("div");
    name.className = "skill-import-name";
    name.textContent = preview.name || preview.suggestedId;
    const description = document.createElement("p");
    description.className = preview.description
      ? "skill-import-description"
      : "settings-hint";
    description.textContent =
      preview.description || t(language, "settingsSkillImportNoDescription");
    summary.append(heading, name, description);
    this.bodyEl.appendChild(summary);

    this.bodyEl.appendChild(this.trustSection(preview));
    this.bodyEl.appendChild(this.targetSection());
    this.bodyEl.appendChild(this.diagnosticsSection(preview));
    this.bodyEl.appendChild(this.filesSection(preview));

    if (this.error) {
      this.bodyEl.appendChild(this.errorBanner(this.error));
    }

    const back = document.createElement("button");
    back.type = "button";
    back.className = "toolbar-btn";
    back.dataset.testid = "skill-import-back";
    back.disabled = this.importing;
    back.textContent = t(language, "settingsSkillImportBack");
    back.onclick = () => {
      this.status = "choose";
      this.source = null;
      this.preview = null;
      this.error = "";
      this.renamed = false;
      this.trustConfirmed = false;
      this.render();
    };
    if (this.scopeSelect) this.scopeSelect.disabled = Boolean(this.options.preset) || this.importing;
    if (this.idInput) this.idInput.disabled = Boolean(this.options.preset) || this.importing;
    const primary = document.createElement("button");
    primary.type = "button";
    primary.className = "toolbar-btn primary";
    primary.dataset.testid = "skill-import-submit";
    primary.disabled = this.importing || !this.canImport(preview);
    primary.textContent = t(
      language,
      this.importing
        ? this.options.preset
          ? "settingsSkillImportUpdating"
          : "settingsSkillImportInstalling"
        : this.options.preset
          ? "settingsSkillImportUpdate"
          : "settingsSkillImportInstall",
    );
    primary.onclick = () => void this.install();
    this.footerEl.append(back, primary);
    this.updateConflict();
  }

  private trustSection(preview: SkillImportPreview): HTMLElement {
    const language = this.options.language;
    const scripts = preview.files.filter((file) => file.script);
    const section = document.createElement("section");
    section.className = "skill-import-trust";
    section.dataset.testid = "skill-import-trust";

    const heading = document.createElement("div");
    heading.className = "skill-import-trust-heading";
    heading.appendChild(createIcon("triangle-alert", 16));
    const title = document.createElement("strong");
    title.textContent = t(language, "settingsSkillImportTrustTitle");
    heading.appendChild(title);

    const text = document.createElement("p");
    text.className = "settings-hint";
    text.textContent = t(language, "settingsSkillImportTrustText");

    const limits = document.createElement("p");
    limits.className = "settings-hint";
    limits.textContent = t(language, "settingsSkillImportTrustLimits");

    section.append(heading, text, limits);

    if (scripts.length > 0) {
      const warning = document.createElement("p");
      warning.className = "skill-import-script-warning";
      warning.dataset.testid = "skill-import-script-warning";
      warning.textContent = t(language, "settingsSkillImportScriptWarning", {
        count: String(scripts.length),
      });
      section.appendChild(warning);

      const confirm = document.createElement("label");
      confirm.className = "skill-import-trust-confirm";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.testid = "skill-import-trust-confirm";
      checkbox.checked = this.trustConfirmed;
      checkbox.onchange = () => {
        this.trustConfirmed = checkbox.checked;
        this.updateConflict();
      };
      const label = document.createElement("span");
      label.textContent = t(language, "settingsSkillImportTrustConfirm");
      confirm.append(checkbox, label);
      section.appendChild(confirm);
    }
    return section;
  }

  private targetSection(): HTMLElement {
    const language = this.options.language;
    const section = document.createElement("section");
    section.className = "skill-import-target";
    const scopeField = document.createElement("label");
    scopeField.className = "skill-import-field";
    const scopeLabel = document.createElement("span");
    scopeLabel.className = "form-label";
    scopeLabel.textContent = t(language, "settingsSkillEditorScope");
    const scope = document.createElement("select");
    scope.className = "settings-select";
    scope.dataset.testid = "skill-import-scope";
    for (const value of ["global", "project"] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = t(
        language,
        value === "global"
          ? "settingsSkillEditorScopeGlobal"
          : "settingsSkillEditorScopeProject",
      );
      option.disabled = value === "project" && !this.options.projectAvailable;
      scope.appendChild(option);
    }
    scope.value = this.scope;
    scope.disabled = Boolean(this.options.preset);
    scope.onchange = () => {
      this.scope = scope.value as SkillScope;
      this.updateConflict();
    };
    scopeField.append(scopeLabel, scope);

    const idField = document.createElement("label");
    idField.className = "skill-import-field";
    const idLabel = document.createElement("span");
    idLabel.className = "form-label";
    idLabel.textContent = t(language, "settingsSkillEditorId");
    const id = document.createElement("input");
    id.type = "text";
    id.className = "text-input";
    id.dataset.testid = "skill-import-id";
    id.value = this.id;
    id.disabled = Boolean(this.options.preset);
    id.spellcheck = false;
    id.autocomplete = "off";
    id.oninput = () => {
      this.id = id.value.trim();
      this.updateConflict();
    };
    const hint = document.createElement("span");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillEditorIdHint");
    idField.append(idLabel, id, hint);

    const idError = document.createElement("span");
    idError.className = "skill-import-field-error";
    idError.dataset.testid = "skill-import-id-error";
    idError.hidden = true;
    const conflict = document.createElement("div");
    conflict.className = "skill-import-conflict";
    conflict.dataset.testid = "skill-import-conflict";
    section.append(scopeField, idField, idError, conflict);
    this.idInput = id;
    this.idErrorEl = idError;
    this.scopeSelect = scope;
    return section;
  }

  private diagnosticsSection(preview: SkillImportPreview): HTMLElement {
    const section = document.createElement("section");
    section.className = "skill-import-diagnostics";
    if (preview.errors.length > 0) {
      section.appendChild(
        this.messageList(
          t(this.options.language, "settingsSkillImportErrors"),
          preview.errors,
          "errors",
          "skill-import-errors",
        ),
      );
    }
    if (preview.warnings.length > 0) {
      section.appendChild(
        this.messageList(
          t(this.options.language, "settingsSkillImportWarnings"),
          preview.warnings,
          "warnings",
          "skill-import-warnings",
        ),
      );
    }
    return section;
  }

  private filesSection(preview: SkillImportPreview): HTMLElement {
    const language = this.options.language;
    const scripts = preview.files.filter((file) => file.script);
    const details = document.createElement("details");
    details.className = "skill-import-files";
    details.dataset.testid = "skill-import-files";
    const summary = document.createElement("summary");
    summary.dataset.testid = "skill-import-files-summary";
    const size = formatTransferBytes(preview.totalBytes);
    summary.textContent = t(language, "settingsSkillImportFiles", {
      count: String(preview.files.length),
      size,
    });
    if (preview.hasBinary) {
      summary.textContent += ` · ${t(language, "settingsSkillImportFileBinary")}`;
    }
    if (scripts.length > 0) {
      summary.textContent += ` · ${t(language, "settingsSkillImportScripts", {
        count: String(scripts.length),
      })}`;
    }
    details.appendChild(summary);
    if (preview.hasBinary) {
      const binary = document.createElement("p");
      binary.className = "settings-hint";
      binary.textContent = t(language, "settingsSkillImportBinary");
      details.appendChild(binary);
    }
    if (scripts.length > 0) {
      const warning = document.createElement("p");
      warning.className = "skill-import-script-warning";
      warning.dataset.testid = "skill-import-scripts";
      warning.textContent = t(language, "settingsSkillImportScriptsHint");
      details.appendChild(warning);
    }
    const list = document.createElement("ul");
    list.className = "skill-import-file-list";
    list.dataset.testid = "skill-import-file-list";
    for (const file of preview.files) {
      const item = document.createElement("li");
      if (file.script) item.classList.add("script");
      const path = document.createElement("code");
      path.textContent = file.path;
      const meta = document.createElement("span");
      meta.className = "settings-hint";
      const parts = [formatTransferBytes(file.size)];
      if (file.binary) {
        parts.push(t(language, "settingsSkillImportFileBinary"));
      }
      if (file.script) {
        parts.push(t(language, "settingsSkillImportFileScript"));
      }
      meta.textContent = parts.join(" · ");
      item.append(path, meta);
      list.appendChild(item);
    }
    details.appendChild(list);
    return details;
  }

  private messageList(
    title: string,
    messages: string[],
    kind: "errors" | "warnings",
    testId: string,
  ): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = `skill-import-messages ${kind}`;
    wrap.dataset.testid = testId;
    const heading = document.createElement("strong");
    heading.textContent = title;
    const list = document.createElement("ul");
    for (const message of messages) {
      const item = document.createElement("li");
      item.textContent = message;
      list.appendChild(item);
    }
    wrap.append(heading, list);
    return wrap;
  }

  private updateConflict(): void {
    const conflictEl = this.bodyEl.querySelector<HTMLElement>(
      '[data-testid="skill-import-conflict"]',
    );
    const primary = this.footerEl.querySelector<HTMLButtonElement>(
      '[data-testid="skill-import-submit"]',
    );
    if (!conflictEl || !this.preview) return;
    conflictEl.replaceChildren();
    if (this.idErrorEl) {
      const invalid = this.id.trim().length > 0 && !validImportId(this.id.trim());
      this.idErrorEl.hidden = !invalid;
      this.idErrorEl.textContent = invalid
        ? t(this.options.language, "settingsSkillEditorErrorId")
        : "";
    }
    const conflict = importConflict(
      this.options.skills,
      this.id,
      this.scope,
    );
    if (!conflict) {
      if (this.options.preset) {
        this.strategy = "replace";
      } else if (!this.renamed) {
        this.strategy = "skip";
      }
      const duplicateName = this.options.skills.find(
        (skill) =>
          skill.id !== this.id.trim() &&
          skill.scope === this.scope &&
          skill.name.trim().toLowerCase() ===
            this.preview!.name.trim().toLowerCase(),
      );
      if (duplicateName) {
        const hint = document.createElement("p");
        hint.className = "settings-hint skill-import-duplicate-name";
        hint.dataset.testid = "skill-import-duplicate-name";
        hint.textContent = t(
          this.options.language,
          "settingsSkillImportDuplicateName",
          { id: duplicateName.id },
        );
        conflictEl.appendChild(hint);
      }
      if (primary) primary.disabled = this.importing || !this.canImport(this.preview);
      return;
    }
    const replaceAllowed =
      canReplaceConflict(conflict) ||
      (this.options.preset !== null &&
        this.options.preset.path === conflict.path);
    if (this.options.preset) {
      this.strategy = "replace";
      if (replaceAllowed) {
        if (primary) primary.disabled = this.importing || !this.canImport(this.preview);
        return;
      }
      const unavailable = document.createElement("p");
      unavailable.className = "skill-import-conflict-text";
      unavailable.textContent = t(
        this.options.language,
        "settingsSkillImportReplaceUnavailable",
      );
      conflictEl.appendChild(unavailable);
      if (primary) primary.disabled = true;
      return;
    }
    if (this.strategy === "replace" && !replaceAllowed) {
      this.strategy = "skip";
    }

    const text = document.createElement("p");
    text.className = "skill-import-conflict-text";
    text.textContent = t(
      this.options.language,
      "settingsSkillImportConflict",
      {
        id: conflict.id,
        scope: t(
          this.options.language,
          this.scope === "global"
            ? "settingsSkillEditorScopeGlobal"
            : "settingsSkillEditorScopeProject",
        ),
      },
    );
    const strategy = document.createElement("select");
    strategy.className = "settings-select";
    strategy.dataset.testid = "skill-import-strategy";
    const options: Array<{
      value: SkillImportStrategy;
      labelKey:
        | "settingsSkillImportStrategySkip"
        | "settingsSkillImportStrategyReplace"
        | "settingsSkillImportStrategyRename";
      disabled: boolean;
    }> = [
      {
        value: "skip",
        labelKey: "settingsSkillImportStrategySkip",
        disabled: false,
      },
      {
        value: "replace",
        labelKey: "settingsSkillImportStrategyReplace",
        disabled: !replaceAllowed,
      },
      {
        value: "rename",
        labelKey: "settingsSkillImportStrategyRename",
        disabled: false,
      },
    ];
    for (const option of options) {
      const element = document.createElement("option");
      element.value = option.value;
      element.textContent = t(this.options.language, option.labelKey);
      element.disabled = option.disabled;
      strategy.appendChild(element);
    }
    strategy.value = this.strategy;
    strategy.onchange = () => {
      this.strategy = strategy.value as SkillImportStrategy;
      this.renamed = this.strategy === "rename";
      if (this.strategy === "rename") {
        this.id = uniqueImportId(
          this.id || this.preview!.suggestedId,
          this.options.skills,
          this.scope,
        );
        const idInput = this.bodyEl.querySelector<HTMLInputElement>(
          '[data-testid="skill-import-id"]',
        );
        if (idInput) idInput.value = this.id;
      }
      this.updateConflict();
    };
    conflictEl.append(text, strategy);
    if (!replaceAllowed) {
      const hint = document.createElement("p");
      hint.className = "settings-hint";
      hint.textContent = t(
        this.options.language,
        "settingsSkillImportReplaceUnavailable",
      );
      conflictEl.appendChild(hint);
    }
    if (this.strategy === "rename") {
      const hint = document.createElement("p");
      hint.className = "settings-hint";
      hint.textContent = t(
        this.options.language,
        "settingsSkillImportRenameHint",
      );
      conflictEl.appendChild(hint);
    }
    if (primary) primary.disabled = this.importing || !this.canImport(this.preview);
  }

  private canImport(preview: SkillImportPreview): boolean {
    if (!preview.valid) return false;
    if (
      preview.files.some((file) => file.script) &&
      !this.trustConfirmed
    ) {
      return false;
    }
    const id = this.id.trim();
    if (!validImportId(id)) return false;
    const conflict = importConflict(this.options.skills, id, this.scope);
    if (!conflict) return true;
    if (this.strategy === "skip") return false;
    if (this.strategy === "replace") {
      return (
        canReplaceConflict(conflict) ||
        (this.options.preset !== null &&
          this.options.preset.path === conflict.path)
      );
    }
    return false;
  }

  private async chooseSource(kind: "folder" | "zip"): Promise<void> {
    this.error = "";
    this.render();
    let source: string | null;
    try {
      source =
        kind === "folder"
          ? await this.options.pickFolder()
          : await this.options.pickZip();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.render();
      return;
    }
    if (!source) return;
    this.source = source;
    this.status = "analyzing";
    this.render();
    try {
      const preview = await this.options.analyze(source);
      if (this.status !== "analyzing" || this.source !== source) return;
      this.preview = preview;
      this.trustConfirmed = false;
      if (this.options.preset) {
        this.scope = this.options.preset.scope;
        this.id = this.options.preset.id;
        this.strategy = "replace";
      } else {
        this.scope = this.options.projectAvailable ? "project" : "global";
        this.id = preview.suggestedId || preview.label;
        this.strategy = "skip";
      }
      this.status = "preview";
      this.error = "";
      this.errorAction = "read";
    } catch (error) {
      this.status = "choose";
      this.errorAction = "read";
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.render();
  }

  private async install(): Promise<void> {
    if (!this.preview || !this.canImport(this.preview)) return;
    const source = this.source;
    if (!source) return;
    this.importing = true;
    this.error = "";
    this.render();
    try {
      const skill = await this.options.importSkill({
        source,
        scope: this.scope,
        id: this.id.trim(),
        strategy: this.strategy,
      });
      this.options.onImported(skill);
    } catch (error) {
      this.importing = false;
      this.errorAction = "install";
      this.error = error instanceof Error ? error.message : String(error);
      this.render();
    }
  }

  private errorBanner(message: string): HTMLElement {
    const banner = document.createElement("div");
    banner.className = "error-banner";
    banner.dataset.testid = "skill-import-error";
    banner.textContent = `${t(
      this.options.language,
      this.errorAction === "install"
        ? "settingsSkillImportInstallError"
        : "settingsSkillImportError",
    )} ${message}`;
    return banner;
  }
}
