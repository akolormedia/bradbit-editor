import { t } from "../i18n";
import { Language, SkillExportResult, SkillInfo } from "../types";
import { createIcon } from "../ui/icons";
import { createIconButton } from "../ui/iconButton";
import { localizedSkillName } from "./skills";
import { formatTransferBytes } from "./skillTransfer";

export interface SkillExportPanelOptions {
  language: Language;
  skill: SkillInfo;
  onCancel: () => void;
  pickFolder: () => Promise<string | null>;
  pickZip: (defaultName: string) => Promise<string | null>;
  exportSkill: (
    destination: string,
    format: "folder" | "zip",
  ) => Promise<SkillExportResult>;
}

export class SkillExportPanel {
  public readonly element: HTMLElement;

  private readonly options: SkillExportPanelOptions;
  private readonly bodyEl: HTMLElement;
  private readonly footerEl: HTMLElement;
  private busy = false;
  private error = "";
  private result: SkillExportResult | null = null;

  constructor(options: SkillExportPanelOptions) {
    this.options = options;
    this.element = document.createElement("div");
    this.element.className = "skill-export";
    this.element.dataset.testid = "skill-export";

    const header = document.createElement("header");
    header.className = "skill-export-header";
    const text = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = t(options.language, "settingsSkillExportTitle");
    text.appendChild(title);
    const close = createIconButton({
      icon: "x",
      label: t(options.language, "close"),
      className: "skill-export-close",
      testId: "skill-export-close",
      onClick: () => this.requestCancel(),
    });
    header.append(text, close);

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "skill-export-body";
    this.footerEl = document.createElement("footer");
    this.footerEl.className = "skill-export-footer";
    this.element.append(header, this.bodyEl, this.footerEl);
    this.render();
  }

  requestCancel(): void {
    if (this.busy) return;
    this.options.onCancel();
  }

  private render(): void {
    const language = this.options.language;
    this.bodyEl.replaceChildren();
    this.footerEl.replaceChildren();

    const summary = document.createElement("div");
    summary.className = "skill-export-summary";
    const name = document.createElement("div");
    name.className = "skill-export-name";
    name.textContent = localizedSkillName(
      this.options.skill,
      language,
    );
    const id = document.createElement("code");
    id.textContent = this.options.skill.id;
    const hint = document.createElement("p");
    hint.className = "settings-hint";
    hint.textContent = t(language, "settingsSkillExportIncludes");
    summary.append(name, id, hint);
    this.bodyEl.appendChild(summary);

    const choices = document.createElement("div");
    choices.className = "skill-export-choices";
    choices.append(
      this.choice(
        "folder",
        "folder-open",
        "settingsSkillExportFolder",
        "settingsSkillExportFolderHint",
      ),
      this.choice(
        "zip",
        "download",
        "settingsSkillExportZip",
        "settingsSkillExportZipHint",
      ),
    );
    this.bodyEl.appendChild(choices);

    if (this.busy) {
      const busy = document.createElement("div");
      busy.className = "skill-export-busy";
      busy.dataset.testid = "skill-export-busy";
      busy.appendChild(createIcon("refresh-cw", 16));
      const text = document.createElement("span");
      text.textContent = t(language, "settingsSkillExporting");
      busy.appendChild(text);
      this.bodyEl.appendChild(busy);
    }
    if (this.result) {
      const success = document.createElement("div");
      success.className = "skill-export-success";
      success.dataset.testid = "skill-export-success";
      const title = document.createElement("strong");
      title.textContent = t(language, "settingsSkillExportSuccess", {
        path: this.result.path,
      });
      const meta = document.createElement("span");
      meta.className = "settings-hint";
      meta.textContent = t(language, "settingsSkillExportResult", {
        count: String(this.result.files),
        size: formatTransferBytes(this.result.bytes),
      });
      success.append(title, meta);
      this.bodyEl.appendChild(success);
    }
    if (this.error) {
      const error = document.createElement("div");
      error.className = "error-banner";
      error.dataset.testid = "skill-export-error";
      error.textContent = `${t(
        language,
        "settingsSkillExportError",
      )} ${this.error}`;
      this.bodyEl.appendChild(error);
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "toolbar-btn";
    close.dataset.testid = "skill-export-cancel";
    close.disabled = this.busy;
    close.textContent = t(language, "settingsSkillExportClose");
    close.onclick = () => this.requestCancel();
    this.footerEl.appendChild(close);
  }

  private choice(
    format: "folder" | "zip",
    icon: "folder-open" | "download",
    labelKey:
      | "settingsSkillExportFolder"
      | "settingsSkillExportZip",
    hintKey:
      | "settingsSkillExportFolderHint"
      | "settingsSkillExportZipHint",
  ): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "skill-export-choice";
    button.dataset.testid = `skill-export-${format}`;
    button.disabled = this.busy;
    button.appendChild(createIcon(icon, 22));
    const title = document.createElement("strong");
    title.textContent = t(this.options.language, labelKey);
    const hint = document.createElement("span");
    hint.className = "settings-hint";
    hint.textContent = t(this.options.language, hintKey);
    button.append(title, hint);
    button.onclick = () => void this.choose(format);
    return button;
  }

  private async choose(format: "folder" | "zip"): Promise<void> {
    if (this.busy) return;
    this.error = "";
    let destination: string | null;
    try {
      destination =
        format === "folder"
          ? await this.options.pickFolder()
          : await this.options.pickZip(`${this.options.skill.id}.zip`);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.render();
      return;
    }
    if (!destination) return;
    this.busy = true;
    this.result = null;
    this.render();
    try {
      this.result = await this.options.exportSkill(destination, format);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.busy = false;
    this.render();
  }
}
