import { t, TranslationKey } from "../i18n";
import { Language } from "../types";
import type { IconName } from "../ui/icons";

export type SettingsCategoryId =
  | "general"
  | "appearance"
  | "editor"
  | "chat"
  | "files"
  | "terminal"
  | "git"
  | "github"
  | "models"
  | "skills";

export interface SettingsCategory {
  id: SettingsCategoryId;
  labelKey: TranslationKey;
  icon: IconName;
}

export interface SettingsEntry {
  id: string;
  category: SettingsCategoryId;
  labelKey: TranslationKey;
  descriptionKey?: TranslationKey;
}

export const SETTINGS_CATEGORIES: SettingsCategory[] = [
  {
    id: "general",
    labelKey: "settingsCategoryGeneral",
    icon: "settings",
  },
  {
    id: "appearance",
    labelKey: "settingsCategoryAppearance",
    icon: "palette",
  },
  {
    id: "editor",
    labelKey: "settingsCategoryEditor",
    icon: "pen-line",
  },
  {
    id: "chat",
    labelKey: "settingsCategoryChat",
    icon: "message-square",
  },
  {
    id: "files",
    labelKey: "settingsCategoryFiles",
    icon: "files",
  },
  {
    id: "terminal",
    labelKey: "settingsCategoryTerminal",
    icon: "terminal",
  },
  {
    id: "git",
    labelKey: "settingsCategoryGit",
    icon: "git-branch",
  },
  {
    id: "github",
    labelKey: "settingsCategoryGithub",
    icon: "github",
  },
  {
    id: "models",
    labelKey: "settingsCategoryModels",
    icon: "sliders-horizontal",
  },
  {
    id: "skills",
    labelKey: "settingsCategorySkills",
    icon: "sparkles",
  },
];

/**
 * Searchable index of every setting exposed by the application.
 *
 * Keeping this list separate from the rendering code lets Settings search
 * cover all categories without duplicating labels or descriptions.
 */
export const SETTINGS_ENTRIES: SettingsEntry[] = [
  {
    id: "language",
    category: "general",
    labelKey: "language",
    descriptionKey: "settingsLanguageHint",
  },
  {
    id: "showDeveloperOptions",
    category: "general",
    labelKey: "showDeveloperOptions",
    descriptionKey: "settingsShowDeveloperOptionsHint",
  },
  {
    id: "theme",
    category: "appearance",
    labelKey: "theme",
    descriptionKey: "settingsThemeHint",
  },
  {
    id: "colorTheme",
    category: "appearance",
    labelKey: "colorTheme",
    descriptionKey: "colorThemeHint",
  },
  {
    id: "fontSize",
    category: "appearance",
    labelKey: "fontSize",
    descriptionKey: "settingsFontSizeHint",
  },
  {
    id: "wordWrap",
    category: "editor",
    labelKey: "wordWrap",
    descriptionKey: "settingsWordWrapHint",
  },
  {
    id: "lineNumbers",
    category: "editor",
    labelKey: "lineNumbers",
    descriptionKey: "settingsLineNumbersHint",
  },
  {
    id: "fountainAutocomplete",
    category: "editor",
    labelKey: "settingsFountainAutocomplete",
    descriptionKey: "settingsFountainAutocompleteHint",
  },
  {
    id: "fountainVisualMode",
    category: "editor",
    labelKey: "settingsFountainVisualMode",
    descriptionKey: "settingsFountainVisualModeHint",
  },
  {
    id: "fountainColumnWidth",
    category: "editor",
    labelKey: "settingsFountainColumnWidth",
    descriptionKey: "settingsFountainColumnWidthHint",
  },
  {
    id: "fountainFont",
    category: "editor",
    labelKey: "settingsFountainFont",
    descriptionKey: "settingsFountainFontHint",
  },
  {
    id: "followActiveFile",
    category: "editor",
    labelKey: "settingsFollowActiveFile",
    descriptionKey: "settingsFollowActiveFileHint",
  },
  {
    id: "contextTips",
    category: "chat",
    labelKey: "settingsContextTips",
    descriptionKey: "settingsContextTipsHint",
  },
  {
    id: "showConfigFiles",
    category: "files",
    labelKey: "showConfigFiles",
    descriptionKey: "settingsShowConfigFilesHint",
  },
  {
    id: "terminalCommand",
    category: "terminal",
    labelKey: "settingsTerminalCommand",
    descriptionKey: "settingsTerminalCommandHint",
  },
  {
    id: "gitAuthorName",
    category: "git",
    labelKey: "gitAuthorName",
    descriptionKey: "gitAuthorHint",
  },
  {
    id: "gitAuthorEmail",
    category: "git",
    labelKey: "gitAuthorEmail",
  },
  {
    id: "gitDeveloperTerms",
    category: "git",
    labelKey: "gitDeveloperTerms",
    descriptionKey: "gitDeveloperTermsHint",
  },
  {
    id: "githubAccount",
    category: "github",
    labelKey: "githubAccountSection",
    descriptionKey: "githubConnectHint",
  },
  {
    id: "githubToken",
    category: "github",
    labelKey: "githubTokenLabel",
    descriptionKey: "githubTokenHint",
  },
  {
    id: "byok",
    category: "models",
    labelKey: "settingsByokTitle",
    descriptionKey: "settingsByokHint",
  },
  {
    id: "searchAiModel",
    category: "models",
    labelKey: "searchAiModelTitle",
    descriptionKey: "searchAiModelHint",
  },
  {
    id: "searchAiEffort",
    category: "models",
    labelKey: "searchAiEffortTitle",
    descriptionKey: "searchAiEffortHint",
  },
  {
    id: "models",
    category: "models",
    labelKey: "chatModelsTitle",
    descriptionKey: "chatModelsHint",
  },
  {
    id: "skills",
    category: "skills",
    labelKey: "settingsSkillsLibrary",
    descriptionKey: "settingsSkillsHint",
  },
];

export function normalizeSettingsSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function categoryMatchesQuery(
  category: SettingsCategory,
  language: Language,
  query: string,
): boolean {
  return normalizeSettingsSearch(t(language, category.labelKey)).includes(query);
}

function entryMatchesQuery(
  entry: SettingsEntry,
  language: Language,
  query: string,
): boolean {
  const text = [
    t(language, entry.labelKey),
    entry.descriptionKey ? t(language, entry.descriptionKey) : "",
  ].join(" ");
  return normalizeSettingsSearch(text).includes(query);
}

export function matchingCategoryIds(
  language: Language,
  query: string,
): SettingsCategoryId[] {
  const normalized = normalizeSettingsSearch(query);
  if (!normalized) return SETTINGS_CATEGORIES.map((category) => category.id);

  return SETTINGS_CATEGORIES.filter((category) => {
    if (categoryMatchesQuery(category, language, normalized)) return true;
    return SETTINGS_ENTRIES.some(
      (entry) =>
        entry.category === category.id &&
        entryMatchesQuery(entry, language, normalized),
    );
  }).map((category) => category.id);
}

/**
 * Returns the entries to show for a category. When the query matches the
 * category name (e.g. "appearance"), all of its settings are shown; when it
 * matches individual rows, only those rows are returned.
 */
export function visibleEntriesForCategory(
  categoryId: SettingsCategoryId,
  language: Language,
  query: string,
): SettingsEntry[] {
  const normalized = normalizeSettingsSearch(query);
  const entries = SETTINGS_ENTRIES.filter((entry) => entry.category === categoryId);
  if (!normalized) return entries;

  const category = SETTINGS_CATEGORIES.find((item) => item.id === categoryId);
  if (category && categoryMatchesQuery(category, language, normalized)) {
    return entries;
  }
  return entries.filter((entry) =>
    entryMatchesQuery(entry, language, normalized),
  );
}
