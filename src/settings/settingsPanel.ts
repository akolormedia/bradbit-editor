import { t } from "../i18n";
import {
  AppSettings,
  ByokProviderStatus,
  FountainFont,
  Language,
  SearchAiEffort,
  SkillActivationState,
  SkillAuditEvent,
  SkillCatalog,
  SkillDocument,
  SkillInfo,
  SkillRuntimeState,
} from "../types";
import {
  DEFAULT_FOUNTAIN_COLUMN_WIDTH,
  MAX_FOUNTAIN_COLUMN_WIDTH,
  MIN_FOUNTAIN_COLUMN_WIDTH,
} from "../editor/fountainVisual";
import { COLOR_THEMES, ColorThemeId } from "../theme/palettes";
import { createIcon } from "../ui/icons";
import { createIconButton } from "../ui/iconButton";
import {
  BYOK_PRESETS,
  byokDraft,
  ByokDraft,
} from "./byok";
import {
  matchingCategoryIds,
  SETTINGS_CATEGORIES,
  SettingsCategoryId,
  visibleEntriesForCategory,
} from "./catalog";
import { SearchAiModelOption } from "./searchAi";
import { isSettingsCategoryVisible } from "./developer";
import { SettingsSkillsState, SkillsBrowser } from "./skillsPanel";

const TERMINAL_PRESETS = ["shell", "opencode", "claude"] as const;

function isTerminalPreset(value: string): boolean {
  return (TERMINAL_PRESETS as readonly string[]).includes(value);
}

export interface SettingsGithubState {
  account: string | null;
  tokenPresent: boolean;
  busy: boolean;
  error: string;
  tokenDraft: string;
}

export interface SettingsByokState {
  providers: ByokProviderStatus[];
  keyDrafts: Record<string, string>;
  busyId: string | null;
  error: string;
}

export interface SettingsSkillsOptions {
  catalog: SkillCatalog | null;
  loading: boolean;
  error: string;
  state: SettingsSkillsState;
  onChange: (patch: Partial<SettingsSkillsState>) => void;
  onRefresh: () => void;
  loadSkill: (path: string) => Promise<SkillDocument>;
  projectAvailable: boolean;
  activation: SkillActivationState;
  activationBusyKey: string | null;
  activationError: string;
  runtime: SkillRuntimeState;
  audit: SkillAuditEvent[];
  auditLoading: boolean;
  auditError: string;
  onRefreshAudit: () => void;
  onCreate: () => void;
  onEdit: (skill: SkillInfo) => void;
  onDuplicate: (skill: SkillInfo) => void;
  onDelete: (skill: SkillInfo) => void;
  onInstall: () => void;
  onUpdate: (skill: SkillInfo) => void;
  onExport: (skill: SkillInfo) => void;
  onSetActivation: (
    key: string,
    target: "global" | "project",
    active: boolean,
  ) => void;
  onClearProjectActivation: (key: string) => void;
}

export interface SettingsPanelOptions {
  language: Language;
  settings: AppSettings;
  github: SettingsGithubState;
  byok: SettingsByokState;
  skills: SettingsSkillsOptions;
  searchAiModels: SearchAiModelOption[];
  searchAiDefaultModel: string;
  initialCategory: SettingsCategoryId;
  initialQuery: string;
  modalError?: string;
  onCategoryChange: (category: SettingsCategoryId) => void;
  onQueryChange: (query: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSaveGitAuthor: (name: string, email: string) => void;
  onGithubTokenDraft: (value: string) => void;
  onConnectGithub: () => void;
  onDisconnectGithub: () => void;
  onOpenGithubTokenPage: () => void;
  onManageModels: () => void;
  onOpenConnectWizard: () => void;
  onByokAdd: (draft: ByokDraft) => void;
  onByokRemove: (providerId: string) => void;
  onByokKeyDraft: (providerId: string, value: string) => void;
  onByokConnect: (providerId: string) => void;
  onByokDisconnect: (providerId: string) => void;
  onClose: () => void;
}

/**
 * Zed-style settings surface: a searchable category list on the left and the
 * active category's controls on the right. Search only rebuilds the nav and
 * content, so typing never loses focus in the search field.
 */
export class SettingsPanel {
  public readonly element: HTMLElement;

  private readonly options: SettingsPanelOptions;
  private readonly navEl: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly clearSearchBtn: HTMLButtonElement;
  private query: string;
  private activeCategory: SettingsCategoryId;
  private customTerminal: string;
  private terminalCustomSelected: boolean;

  constructor(options: SettingsPanelOptions) {
    this.options = options;
    this.query = options.initialQuery;
    this.activeCategory = options.initialCategory;
    this.customTerminal = isTerminalPreset(options.settings.terminalCommand)
      ? ""
      : options.settings.terminalCommand;
    this.terminalCustomSelected = !isTerminalPreset(
      options.settings.terminalCommand,
    );

    this.element = document.createElement("div");
    this.element.className = "settings-shell";

    const header = document.createElement("header");
    header.className = "settings-header";
    const title = document.createElement("h3");
    title.textContent = t(options.language, "settings");
    const closeBtn = createIconButton({
      icon: "x",
      label: t(options.language, "close"),
      className: "settings-close-btn",
      testId: "settings-close",
      onClick: () => this.options.onClose(),
    });
    header.append(title, closeBtn);

    const body = document.createElement("div");
    body.className = "settings-body";

    const sidebar = document.createElement("aside");
    sidebar.className = "settings-sidebar";
    const searchWrap = document.createElement("div");
    searchWrap.className = "settings-search";
    const searchIcon = document.createElement("span");
    searchIcon.className = "settings-search-icon";
    searchIcon.appendChild(createIcon("search", 14));
    this.searchInput = document.createElement("input");
    this.searchInput.type = "text";
    this.searchInput.className = "settings-search-input";
    this.searchInput.dataset.testid = "settings-search";
    this.searchInput.autocomplete = "off";
    this.searchInput.spellcheck = false;
    this.searchInput.setAttribute("autocorrect", "off");
    this.searchInput.setAttribute("autocapitalize", "off");
    this.searchInput.placeholder = t(
      options.language,
      "settingsSearchPlaceholder",
    );
    this.searchInput.value = this.query;
    this.searchInput.oninput = () => {
      this.query = this.searchInput.value;
      this.options.onQueryChange(this.query);
      this.refresh();
    };
    this.clearSearchBtn = createIconButton({
      icon: "x",
      label: t(options.language, "close"),
      className: "settings-search-clear",
      testId: "settings-search-clear",
      plain: true,
      onClick: () => {
        this.query = "";
        this.searchInput.value = "";
        this.options.onQueryChange("");
        this.refresh();
        this.searchInput.focus();
      },
    });
    searchWrap.append(searchIcon, this.searchInput, this.clearSearchBtn);

    this.navEl = document.createElement("nav");
    this.navEl.className = "settings-nav";
    this.navEl.setAttribute("aria-label", t(options.language, "settings"));
    sidebar.append(searchWrap, this.navEl);

    this.contentEl = document.createElement("section");
    this.contentEl.className = "settings-content";

    body.append(sidebar, this.contentEl);
    this.element.append(header, body);

    this.refresh();
  }

  private visibleMatches(): SettingsCategoryId[] {
    return matchingCategoryIds(this.options.language, this.query).filter(
      (category) => isSettingsCategoryVisible(category, this.options.settings),
    );
  }

  private refresh(): void {
    const matches = this.visibleMatches();
    if (!matches.includes(this.activeCategory)) {
      this.activeCategory = matches[0] ?? "general";
      this.options.onCategoryChange(this.activeCategory);
    }

    this.renderNav(matches);
    this.renderContent();
    this.clearSearchBtn.hidden = this.query.length === 0;
  }

  private renderNav(matches: SettingsCategoryId[]): void {
    this.navEl.replaceChildren();
    for (const category of SETTINGS_CATEGORIES) {
      if (!matches.includes(category.id)) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "settings-nav-item";
      button.dataset.settingsCategory = category.id;
      button.dataset.testid = `settings-nav-${category.id}`;
      button.classList.toggle("active", category.id === this.activeCategory);
      button.setAttribute(
        "aria-current",
        category.id === this.activeCategory ? "page" : "false",
      );
      button.append(
        createIcon(category.icon, 15),
        document.createTextNode(t(this.options.language, category.labelKey)),
      );
      button.onclick = () => {
        this.activeCategory = category.id;
        this.options.onCategoryChange(category.id);
        this.refresh();
        this.navEl
          .querySelector<HTMLButtonElement>(
            `[data-settings-category="${category.id}"]`,
          )
          ?.focus();
      };
      this.navEl.appendChild(button);
    }
  }

  private renderContent(): void {
    this.contentEl.replaceChildren();

    if (this.options.modalError) {
      const error = document.createElement("div");
      error.className = "error-banner";
      error.textContent = this.options.modalError;
      this.contentEl.appendChild(error);
    }

    const matches = this.visibleMatches();
    if (matches.length === 0) {
      this.contentEl.appendChild(
        this.emptyMessage(t(this.options.language, "settingsNoResults")),
      );
      return;
    }

    const category = SETTINGS_CATEGORIES.find(
      (item) => item.id === this.activeCategory,
    );
    if (!category) return;

    const entries = visibleEntriesForCategory(
      this.activeCategory,
      this.options.language,
      this.query,
    );
    if (entries.length === 0) {
      this.contentEl.appendChild(
        this.emptyMessage(t(this.options.language, "settingsNoResults")),
      );
      return;
    }

    const heading = document.createElement("h4");
    heading.className = "settings-category-title";
    heading.textContent = t(this.options.language, category.labelKey);
    this.contentEl.appendChild(heading);

    const has = (id: string) => entries.some((entry) => entry.id === id);

    switch (this.activeCategory) {
      case "general":
        this.renderGeneral(has);
        break;
      case "appearance":
        this.renderAppearance(has);
        break;
      case "editor":
        this.renderEditor(has);
        break;
      case "chat":
        this.renderChat(has);
        break;
      case "files":
        this.renderFiles(has);
        break;
      case "terminal":
        this.renderTerminal(has);
        break;
      case "git":
        this.renderGit(has);
        break;
      case "github":
        this.renderGithub(has);
        break;
      case "models":
        this.renderModels(has);
        break;
      case "skills":
        this.renderSkills();
        break;
    }
  }

  private renderGeneral(has: (id: string) => boolean): void {
    if (has("language")) {
      const select = this.selectControl(
        "settings-language",
        [
          { value: "es", label: "Español" },
          { value: "en", label: "English" },
        ],
        this.options.settings.language,
        (value) =>
          this.options.onUpdateSettings({ language: value as Language }),
      );
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "language"),
          t(this.options.language, "settingsLanguageHint"),
          select,
        ),
      );
    }

    if (has("showDeveloperOptions")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "showDeveloperOptions"),
          t(this.options.language, "settingsShowDeveloperOptionsHint"),
          this.switchControl(
            "settings-developer-options",
            this.options.settings.showDeveloperOptions,
            (checked) =>
              this.options.onUpdateSettings({ showDeveloperOptions: checked }),
            t(this.options.language, "showDeveloperOptions"),
          ),
        ),
      );
    }
  }

  private renderAppearance(has: (id: string) => boolean): void {
    if (has("theme")) {
      const theme = this.selectControl(
        "settings-theme",
        [
          {
            value: "dark",
            label: t(this.options.language, "themeDark"),
          },
          {
            value: "light",
            label: t(this.options.language, "themeLight"),
          },
          {
            value: "system",
            label: t(this.options.language, "themeSystem"),
          },
        ],
        this.options.settings.theme,
        (value) =>
          this.options.onUpdateSettings({
            theme: value as AppSettings["theme"],
          }),
      );
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "theme"),
          t(this.options.language, "settingsThemeHint"),
          theme,
        ),
      );
    }

    if (has("colorTheme")) {
      const colorTheme = this.selectControl(
        "settings-color-theme",
        COLOR_THEMES.map((theme) => ({
          value: theme.id,
          label: t(this.options.language, theme.labelKey),
        })),
        this.options.settings.colorTheme,
        (value) =>
          this.options.onUpdateSettings({
            colorTheme: value as ColorThemeId,
          }),
      );
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "colorTheme"),
          t(this.options.language, "colorThemeHint"),
          colorTheme,
        ),
      );
    }

    if (has("fontSize")) {
      const control = document.createElement("div");
      control.className = "settings-range-wrap";
      const value = document.createElement("span");
      value.className = "settings-range-value";
      value.textContent = `${this.options.settings.fontSize}px`;
      const range = document.createElement("input");
      range.type = "range";
      range.className = "settings-range";
      range.dataset.testid = "settings-font-size";
      range.setAttribute(
        "aria-label",
        t(this.options.language, "fontSize"),
      );
      range.min = "12";
      range.max = "24";
      range.value = String(this.options.settings.fontSize);
      range.oninput = () => {
        value.textContent = `${range.value}px`;
      };
      range.onchange = () =>
        this.options.onUpdateSettings({ fontSize: Number(range.value) });
      control.append(range, value);
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "fontSize"),
          t(this.options.language, "settingsFontSizeHint"),
          control,
        ),
      );
    }
  }

  private renderEditor(has: (id: string) => boolean): void {
    if (has("wordWrap")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "wordWrap"),
          t(this.options.language, "settingsWordWrapHint"),
          this.switchControl(
            "settings-word-wrap",
            this.options.settings.wordWrap,
            (checked) => this.options.onUpdateSettings({ wordWrap: checked }),
            t(this.options.language, "wordWrap"),
          ),
        ),
      );
    }
    if (has("lineNumbers")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "lineNumbers"),
          t(this.options.language, "settingsLineNumbersHint"),
          this.switchControl(
            "settings-line-numbers",
            this.options.settings.lineNumbers,
            (checked) => this.options.onUpdateSettings({ lineNumbers: checked }),
            t(this.options.language, "lineNumbers"),
          ),
        ),
      );
    }
    if (has("fountainAutocomplete")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsFountainAutocomplete"),
          t(this.options.language, "settingsFountainAutocompleteHint"),
          this.switchControl(
            "settings-fountain-autocomplete",
            this.options.settings.fountainAutocomplete,
            (checked) =>
              this.options.onUpdateSettings({ fountainAutocomplete: checked }),
            t(this.options.language, "settingsFountainAutocomplete"),
          ),
        ),
      );
    }
    if (has("fountainVisualMode")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsFountainVisualMode"),
          t(this.options.language, "settingsFountainVisualModeHint"),
          this.switchControl(
            "settings-fountain-visual-mode",
            this.options.settings.fountainVisualMode,
            (checked) =>
              this.options.onUpdateSettings({ fountainVisualMode: checked }),
            t(this.options.language, "settingsFountainVisualMode"),
          ),
        ),
      );
    }
    if (has("fountainColumnWidth")) {
      const control = document.createElement("div");
      control.className = "settings-range-wrap";
      const value = document.createElement("span");
      value.className = "settings-range-value";
      const initial = Number.isFinite(
        this.options.settings.fountainColumnWidth,
      )
        ? this.options.settings.fountainColumnWidth
        : DEFAULT_FOUNTAIN_COLUMN_WIDTH;
      value.textContent = `${initial}ch`;
      const range = document.createElement("input");
      range.type = "range";
      range.className = "settings-range";
      range.dataset.testid = "settings-fountain-column-width";
      range.setAttribute(
        "aria-label",
        t(this.options.language, "settingsFountainColumnWidth"),
      );
      range.min = String(MIN_FOUNTAIN_COLUMN_WIDTH);
      range.max = String(MAX_FOUNTAIN_COLUMN_WIDTH);
      range.value = String(initial);
      range.oninput = () => {
        value.textContent = `${range.value}ch`;
      };
      range.onchange = () =>
        this.options.onUpdateSettings({
          fountainColumnWidth: Number(range.value),
        });
      control.append(range, value);
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsFountainColumnWidth"),
          t(this.options.language, "settingsFountainColumnWidthHint"),
          control,
        ),
      );
    }
    if (has("fountainFont")) {
      const font = this.selectControl(
        "settings-fountain-font",
        [
          {
            value: "mono",
            label: t(this.options.language, "settingsFountainFontMono"),
          },
          {
            value: "editor",
            label: t(this.options.language, "settingsFountainFontEditor"),
          },
          {
            value: "courier",
            label: t(this.options.language, "settingsFountainFontCourier"),
          },
        ],
        this.options.settings.fountainFont,
        (value) =>
          this.options.onUpdateSettings({
            fountainFont: value as FountainFont,
          }),
      );
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsFountainFont"),
          t(this.options.language, "settingsFountainFontHint"),
          font,
        ),
      );
    }
    if (has("followActiveFile")) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsFollowActiveFile"),
          t(this.options.language, "settingsFollowActiveFileHint"),
          this.switchControl(
            "settings-follow-active-file",
            this.options.settings.followActiveFile,
            (checked) =>
              this.options.onUpdateSettings({ followActiveFile: checked }),
            t(this.options.language, "settingsFollowActiveFile"),
          ),
        ),
      );
    }
  }

  private renderChat(has: (id: string) => boolean): void {
    if (!has("contextTips")) return;
    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "settingsContextTips"),
        t(this.options.language, "settingsContextTipsHint"),
        this.switchControl(
          "settings-context-tips",
          this.options.settings.contextTips,
          (checked) => this.options.onUpdateSettings({ contextTips: checked }),
          t(this.options.language, "settingsContextTips"),
        ),
      ),
    );
  }

  private renderFiles(has: (id: string) => boolean): void {
    if (!has("showConfigFiles")) return;
    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "showConfigFiles"),
        t(this.options.language, "settingsShowConfigFilesHint"),
        this.switchControl(
          "settings-config-files",
          this.options.settings.showConfigFiles,
          (checked) => this.options.onUpdateSettings({ showConfigFiles: checked }),
          t(this.options.language, "showConfigFiles"),
        ),
      ),
    );
  }

  private renderTerminal(has: (id: string) => boolean): void {
    if (!has("terminalCommand")) return;
    const current = this.options.settings.terminalCommand;
    const preset = this.terminalCustomSelected ? "custom" : current;
    const select = this.selectControl(
      "settings-terminal-command",
      [
        {
          value: "shell",
          label: t(this.options.language, "terminalCommandShell"),
        },
        {
          value: "opencode",
          label: t(this.options.language, "terminalCommandOpenCode"),
        },
        {
          value: "claude",
          label: t(this.options.language, "terminalCommandClaude"),
        },
        {
          value: "custom",
          label: t(this.options.language, "terminalCommandCustom"),
        },
      ],
      preset,
      (value) => {
        if (value === "custom") {
          this.terminalCustomSelected = true;
          this.customTerminal = isTerminalPreset(current) ? "" : current;
          this.renderContent();
          this.contentEl
            .querySelector<HTMLInputElement>(
              '[data-testid="settings-terminal-custom"]',
            )
            ?.focus();
          return;
        }
        this.terminalCustomSelected = false;
        this.options.onUpdateSettings({ terminalCommand: value });
      },
    );
    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "settingsTerminalCommand"),
        t(this.options.language, "settingsTerminalCommandHint"),
        select,
      ),
    );

    if (preset === "custom") {
      const group = document.createElement("div");
      group.className = "settings-control-group";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "settings-text-input";
      input.dataset.testid = "settings-terminal-custom";
      input.value = this.customTerminal;
      input.placeholder = t(
        this.options.language,
        "settingsTerminalCustomPlaceholder",
      );
      input.onkeydown = (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          this.saveCustomTerminal();
        }
      };
      const save = document.createElement("button");
      save.type = "button";
      save.className = "toolbar-btn primary";
      save.dataset.testid = "settings-terminal-custom-save";
      save.textContent = t(this.options.language, "save");
      save.disabled = !this.customTerminal.trim();
      save.onclick = () => this.saveCustomTerminal();
      input.oninput = () => {
        this.customTerminal = input.value;
        save.disabled = !this.customTerminal.trim();
      };
      group.append(input, save);
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "settingsTerminalCustom"),
          t(this.options.language, "settingsTerminalCustomPlaceholder"),
          group,
        ),
      );
    }
  }

  private saveCustomTerminal(): void {
    const value = this.customTerminal.trim();
    if (!value) return;
    this.options.onUpdateSettings({ terminalCommand: value });
  }

  private renderGit(has: (id: string) => boolean): void {
    const group = document.createElement("div");
    group.className = "settings-control-stack";

    if (has("gitAuthorName")) {
      const name = document.createElement("input");
      name.type = "text";
      name.className = "settings-text-input";
      name.dataset.testid = "settings-git-author-name";
      name.value = this.options.settings.gitAuthorName;
      name.placeholder = "Ada Lovelace";
      group.appendChild(name);
    }
    if (has("gitAuthorEmail")) {
      const email = document.createElement("input");
      email.type = "email";
      email.className = "settings-text-input";
      email.dataset.testid = "settings-git-author-email";
      email.value = this.options.settings.gitAuthorEmail;
      email.placeholder = "ada@example.com";
      group.appendChild(email);
    }

    const save = document.createElement("button");
    save.type = "button";
    save.className = "toolbar-btn primary";
    save.dataset.testid = "settings-git-author-save";
    save.textContent = t(this.options.language, "save");
    save.onclick = () => {
      const name =
        group.querySelector<HTMLInputElement>(
          '[data-testid="settings-git-author-name"]',
        )?.value ?? this.options.settings.gitAuthorName;
      const email =
        group.querySelector<HTMLInputElement>(
          '[data-testid="settings-git-author-email"]',
        )?.value ?? this.options.settings.gitAuthorEmail;
      this.options.onSaveGitAuthor(name, email);
    };
    group.appendChild(save);

    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "gitAuthorSection"),
        t(this.options.language, "gitAuthorHint"),
        group,
      ),
    );

    if (
      this.options.settings.showDeveloperOptions &&
      has("gitDeveloperTerms")
    ) {
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "gitDeveloperTerms"),
          t(this.options.language, "gitDeveloperTermsHint"),
          this.switchControl(
            "settings-git-developer-terms",
            this.options.settings.gitDeveloperTerms,
            (checked) =>
              this.options.onUpdateSettings({ gitDeveloperTerms: checked }),
            t(this.options.language, "gitDeveloperTerms"),
          ),
        ),
      );
    }
  }

  private renderGithub(has: (id: string) => boolean): void {
    const github = this.options.github;
    if (github.error) {
      const error = document.createElement("div");
      error.className = "error-banner";
      error.textContent = github.error;
      this.contentEl.appendChild(error);
    }

    if (github.account) {
      if (!has("githubAccount")) return;
      const connected = document.createElement("span");
      connected.className = "settings-github-status";
      connected.textContent = t(this.options.language, "githubConnectedAs", {
        login: github.account,
      });
      const disconnect = document.createElement("button");
      disconnect.type = "button";
      disconnect.className = "toolbar-btn";
      disconnect.dataset.testid = "settings-github-disconnect";
      disconnect.disabled = github.busy;
      disconnect.textContent = t(
        this.options.language,
        github.busy ? "githubDisconnecting" : "githubDisconnect",
      );
      disconnect.onclick = () => this.options.onDisconnectGithub();
      const group = document.createElement("div");
      group.className = "settings-control-group";
      group.append(connected, disconnect);
      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "githubAccountSection"),
          t(this.options.language, "githubConnectHint"),
          group,
        ),
      );
      return;
    }

    if (!has("githubToken") && !has("githubAccount")) return;

    const group = document.createElement("div");
    group.className = "settings-control-stack";
    const token = document.createElement("input");
    token.type = "password";
    token.className = "settings-text-input";
    token.dataset.testid = "settings-github-token";
    token.autocomplete = "off";
    token.spellcheck = false;
    token.value = github.tokenDraft;
    token.placeholder = t(this.options.language, "githubTokenPlaceholder");
    token.onkeydown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.options.onConnectGithub();
      }
    };
    group.appendChild(token);

    const hint = document.createElement("p");
    hint.className = "settings-hint";
    hint.textContent = t(this.options.language, "githubTokenHint");
    group.appendChild(hint);

    const actions = document.createElement("div");
    actions.className = "settings-control-group";
    const connect = document.createElement("button");
    connect.type = "button";
    connect.className = "toolbar-btn primary";
    connect.dataset.testid = "settings-github-connect";
    connect.disabled = github.busy || !github.tokenDraft.trim();
    connect.textContent = t(
      this.options.language,
      github.busy ? "githubConnecting" : "githubConnectAction",
    );
    connect.onclick = () => this.options.onConnectGithub();
    token.oninput = () => {
      this.options.onGithubTokenDraft(token.value);
      connect.disabled = github.busy || !token.value.trim();
    };

    const createToken = document.createElement("button");
    createToken.type = "button";
    createToken.className = "versions-link-btn";
    createToken.dataset.testid = "settings-github-token-link";
    createToken.textContent = t(this.options.language, "githubCreateToken");
    createToken.onclick = () => this.options.onOpenGithubTokenPage();
    actions.append(connect, createToken);
    group.appendChild(actions);

    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "githubAccountSection"),
        t(this.options.language, "githubConnectHint"),
        group,
      ),
    );
  }

  private renderModels(has: (id: string) => boolean): void {
    if (has("searchAiModel") || has("searchAiEffort")) {
      this.renderSearchAiModel();
    }
    if (has("models")) {
      const group = document.createElement("div");
      group.className = "settings-control-stack";
      const summary = document.createElement("p");
      summary.className = "settings-hint";
      summary.textContent = t(this.options.language, "settingsModelsSummary", {
        hidden: String(this.options.settings.hiddenModels.length),
        recent: String(this.options.settings.recentModels.length),
      });
      const manage = document.createElement("button");
      manage.type = "button";
      manage.className = "toolbar-btn";
      manage.dataset.testid = "settings-manage-models";
      manage.textContent = t(this.options.language, "chatManageModels");
      manage.onclick = () => this.options.onManageModels();
      group.append(summary, manage);

      this.contentEl.appendChild(
        this.row(
          t(this.options.language, "chatModelsTitle"),
          t(this.options.language, "chatModelsHint"),
          group,
        ),
      );
    }
    if (has("byok")) this.renderByok();
  }

  private renderSkills(): void {
    const browser = new SkillsBrowser({
      language: this.options.language,
      ...this.options.skills,
    });
    this.contentEl.appendChild(browser.element);
  }

  private renderSearchAiModel(): void {
    const value = this.options.settings.searchAiModel;
    const modelOptions = [
      {
        value: "",
        label: t(this.options.language, "searchAiModelDefault"),
      },
      ...this.options.searchAiModels,
    ];
    if (value && !modelOptions.some((option) => option.value === value)) {
      modelOptions.push({
        value,
        label: t(this.options.language, "searchAiModelUnavailable"),
      });
    }
    const model = this.selectControl(
      "settings-search-ai-model",
      modelOptions,
      value,
      (next) => this.options.onUpdateSettings({ searchAiModel: next }),
    );
    model.classList.add("settings-search-ai-model");

    const effortLabel = document.createElement("span");
    effortLabel.className = "settings-inline-label";
    effortLabel.textContent = t(this.options.language, "searchAiEffortLabel");
    effortLabel.title = t(this.options.language, "searchAiEffortHint");
    const effort = this.selectControl(
      "settings-search-ai-effort",
      [
        { value: "none", label: t(this.options.language, "searchAiEffortNone") },
        { value: "low", label: t(this.options.language, "searchAiEffortLow") },
        {
          value: "high",
          label: t(this.options.language, "searchAiEffortHigh"),
        },
        { value: "max", label: t(this.options.language, "searchAiEffortMax") },
      ],
      this.options.settings.searchAiEffort,
      (next) =>
        this.options.onUpdateSettings({
          searchAiEffort: next as SearchAiEffort,
        }),
    );
    effort.classList.add("settings-search-ai-effort");
    effort.title = t(this.options.language, "searchAiEffortHint");

    const controls = document.createElement("div");
    controls.className = "settings-search-ai-controls";
    controls.append(model, effortLabel, effort);

    const stack = document.createElement("div");
    stack.className = "settings-control-stack settings-search-ai-stack";
    const effective = value
      ? modelOptions.find((option) => option.value === value)?.label
      : this.options.searchAiDefaultModel;
    const current = document.createElement("p");
    current.className = "settings-hint";
    current.dataset.testid = "settings-search-ai-current";
    current.textContent = effective
      ? t(this.options.language, "searchAiModelEffective", {
          model: effective,
        })
      : t(this.options.language, "searchAiModelNoModel");
    stack.append(controls, current);
    this.contentEl.appendChild(
      this.row(
        t(this.options.language, "searchAiModelTitle"),
        t(this.options.language, "searchAiModelHint"),
        stack,
      ),
    );
  }

  private byokKindLabel(kind: string): string {
    if (kind === "custom") return t(this.options.language, "settingsByokCustom");
    return BYOK_PRESETS.find((preset) => preset.kind === kind)?.name ?? kind;
  }

  private renderByok(): void {
    const language = this.options.language;
    const byok = this.options.byok;
    const group = document.createElement("div");
    group.className = "settings-control-stack byok-stack";
    group.dataset.testid = "settings-byok";

    if (byok.error) {
      const error = document.createElement("div");
      error.className = "error-banner";
      error.dataset.testid = "byok-error";
      error.textContent = byok.error;
      group.appendChild(error);
    }

    if (byok.providers.length === 0) {
      const empty = document.createElement("p");
      empty.className = "settings-hint";
      empty.textContent = t(language, "settingsByokEmpty");
      group.appendChild(empty);
    }

    const wizard = document.createElement("button");
    wizard.type = "button";
    wizard.className = "toolbar-btn primary byok-wizard-btn";
    wizard.dataset.testid = "settings-byok-wizard";
    wizard.textContent = t(language, "settingsByokWizard");
    wizard.onclick = () => this.options.onOpenConnectWizard();
    group.appendChild(wizard);

    for (const provider of byok.providers) {
      group.appendChild(this.byokProviderCard(provider));
    }
    group.appendChild(this.byokAddForm());

    this.contentEl.appendChild(
      this.row(
        t(language, "settingsByokTitle"),
        t(language, "settingsByokHint"),
        group,
      ),
    );
  }

  private byokProviderCard(provider: ByokProviderStatus): HTMLElement {
    const language = this.options.language;
    const busy = this.options.byok.busyId === provider.id;
    const card = document.createElement("div");
    card.className = "byok-provider";
    card.dataset.testid = `byok-provider-${provider.id}`;

    const header = document.createElement("div");
    header.className = "byok-provider-header";
    const title = document.createElement("div");
    title.className = "byok-provider-name";
    title.textContent = provider.name;
    const status = document.createElement("span");
    status.className = `byok-status ${provider.hasKey ? "connected" : "missing"}`;
    status.textContent = t(
      language,
      provider.hasKey ? "settingsByokConnected" : "settingsByokMissingKey",
    );
    header.append(title, status);

    const meta = document.createElement("div");
    meta.className = "byok-provider-meta";
    const kind = document.createElement("span");
    kind.textContent = this.byokKindLabel(provider.kind);
    const env = document.createElement("code");
    env.textContent = provider.envVar;
    meta.append(kind, env);

    const keyRow = document.createElement("div");
    keyRow.className = "byok-key-row";
    const input = document.createElement("input");
    input.type = "password";
    input.className = "text-input";
    input.dataset.testid = `byok-key-${provider.id}`;
    input.value = this.options.byok.keyDrafts[provider.id] ?? "";
    input.placeholder = t(
      language,
      provider.hasKey ? "settingsByokKeyReplace" : "settingsByokKeyPlaceholder",
    );
    input.disabled = busy;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.oninput = () => {
      this.options.onByokKeyDraft(provider.id, input.value);
      updateSaveState();
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter" && input.value.trim() && !busy) {
        event.preventDefault();
        this.options.onByokConnect(provider.id);
      }
    };

    const save = document.createElement("button");
    save.type = "button";
    save.className = "toolbar-btn primary";
    save.dataset.testid = `byok-connect-${provider.id}`;
    save.disabled = busy || !input.value.trim();
    save.textContent = busy
      ? t(language, "settingsByokWorking")
      : t(
          language,
          provider.hasKey ? "settingsByokSaveKey" : "settingsByokConnect",
        );
    save.onclick = () => this.options.onByokConnect(provider.id);
    const updateSaveState = () => {
      save.disabled = busy || !input.value.trim();
    };
    keyRow.append(input, save);

    if (provider.hasKey) {
      const disconnect = document.createElement("button");
      disconnect.type = "button";
      disconnect.className = "toolbar-btn";
      disconnect.dataset.testid = `byok-disconnect-${provider.id}`;
      disconnect.disabled = busy;
      disconnect.textContent = t(language, "settingsByokDisconnect");
      disconnect.onclick = () => this.options.onByokDisconnect(provider.id);
      keyRow.appendChild(disconnect);
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "versions-link-btn byok-remove";
    remove.dataset.testid = `byok-remove-${provider.id}`;
    remove.disabled = busy;
    remove.textContent = t(language, "settingsByokRemove");
    remove.onclick = () => this.options.onByokRemove(provider.id);

    card.append(header, meta, keyRow, remove);
    return card;
  }

  private byokAddForm(): HTMLElement {
    const language = this.options.language;
    const form = document.createElement("div");
    form.className = "byok-add";
    form.dataset.testid = "byok-add";

    const heading = document.createElement("div");
    heading.className = "byok-add-title";
    heading.textContent = t(language, "settingsByokAdd");

    const kindLabel = document.createElement("label");
    kindLabel.className = "form-label";
    kindLabel.textContent = t(language, "settingsByokKind");
    const kind = document.createElement("select");
    kind.className = "select-input";
    kind.dataset.testid = "byok-add-kind";
    for (const preset of BYOK_PRESETS) {
      const option = document.createElement("option");
      option.value = preset.kind;
      option.textContent = preset.name;
      kind.appendChild(option);
    }
    const custom = document.createElement("option");
    custom.value = "custom";
    custom.textContent = t(language, "settingsByokCustom");
    kind.appendChild(custom);

    const customFields = document.createElement("div");
    customFields.className = "byok-custom-fields";
    customFields.hidden = true;
    const field = (
      id: string,
      labelKey:
        | "settingsByokId"
        | "settingsByokName"
        | "settingsByokBaseUrl"
        | "settingsByokModel",
      placeholder: string,
    ) => {
      const wrapper = document.createElement("label");
      wrapper.className = "byok-field";
      const label = document.createElement("span");
      label.className = "form-label";
      label.textContent = t(language, labelKey);
      const input = document.createElement("input");
      input.className = "text-input";
      input.dataset.testid = id;
      input.placeholder = placeholder;
      wrapper.append(label, input);
      customFields.appendChild(wrapper);
      return input;
    };
    const idInput = field("byok-add-id", "settingsByokId", "mi-proveedor");
    const nameInput = field("byok-add-name", "settingsByokName", "Mi proveedor");
    const baseUrlInput = field(
      "byok-add-base-url",
      "settingsByokBaseUrl",
      "https://api.example.com/v1",
    );
    const modelInput = field(
      "byok-add-model",
      "settingsByokModel",
      "mi-modelo",
    );

    kind.onchange = () => {
      customFields.hidden = kind.value !== "custom";
    };

    const add = document.createElement("button");
    add.type = "button";
    add.className = "toolbar-btn primary";
    add.dataset.testid = "byok-add-submit";
    add.textContent = t(language, "settingsByokAddAction");
    add.onclick = () => {
      const draft = byokDraft(kind.value as ByokDraft["kind"]);
      if (kind.value === "custom") {
        draft.id = idInput.value;
        draft.name = nameInput.value;
        draft.baseUrl = baseUrlInput.value;
        draft.model = modelInput.value;
      }
      this.options.onByokAdd(draft);
    };

    const head = document.createElement("div");
    head.className = "byok-add-row";
    const kindField = document.createElement("label");
    kindField.className = "byok-field";
    kindField.append(kindLabel, kind);
    head.append(kindField, add);

    form.append(heading, head, customFields);
    return form;
  }

  private row(
    label: string,
    description: string,
    control: HTMLElement,
  ): HTMLElement {
    const row = document.createElement("div");
    row.className = "settings-row";
    const text = document.createElement("div");
    text.className = "settings-row-text";
    const labelEl = document.createElement("div");
    labelEl.className = "settings-row-label";
    labelEl.textContent = label;
    const descriptionEl = document.createElement("div");
    descriptionEl.className = "settings-row-description";
    descriptionEl.textContent = description;
    text.append(labelEl, descriptionEl);
    row.append(text, control);
    return row;
  }

  private selectControl(
    testId: string,
    options: Array<{ value: string; label: string }>,
    value: string,
    onChange: (value: string) => void,
  ): HTMLSelectElement {
    const select = document.createElement("select");
    select.className = "settings-select";
    select.dataset.testid = testId;
    for (const option of options) {
      const optionEl = document.createElement("option");
      optionEl.value = option.value;
      optionEl.textContent = option.label;
      select.appendChild(optionEl);
    }
    select.value = value;
    select.onchange = () => onChange(select.value);
    return select;
  }

  private switchControl(
    testId: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
    labelText: string,
  ): HTMLElement {
    const label = document.createElement("label");
    label.className = "settings-switch";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.testid = testId;
    input.setAttribute("aria-label", labelText);
    input.checked = checked;
    input.onchange = () => onChange(input.checked);
    const track = document.createElement("span");
    track.className = "settings-switch-track";
    label.append(input, track);
    return label;
  }

  private emptyMessage(message: string): HTMLElement {
    const empty = document.createElement("div");
    empty.className = "settings-empty";
    empty.textContent = message;
    return empty;
  }
}
