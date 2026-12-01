import { KitCommand } from "../types";

/**
 * Commands provided by Bradbit itself, available in every project with or
 * without a kit. Their runtime definitions are injected through
 * `OPENCODE_CONFIG_CONTENT.commands`; the Git behavior lives in the general
 * `git-versioning` skill.
 */
export const GENERAL_COMMANDS: KitCommand[] = [
  {
    id: "save-version",
    name: "Save version",
    description:
      "Saves the current project state as a Git version after the user approves it.",
    agent: null,
    path: "builtin:save-version",
    aliases: ["save-version"],
    i18n: {
      es: {
        name: "Guardar versión",
        description:
          "Guarda el estado actual del proyecto como una versión de Git después de que el usuario lo apruebe.",
        aliases: ["guardar-version"],
      },
    },
  },
  {
    id: "history",
    name: "History",
    description: "Summarizes the recent saved versions of the project.",
    agent: null,
    path: "builtin:history",
    aliases: ["history"],
    i18n: {
      es: {
        name: "Historial",
        description:
          "Resume las versiones guardadas recientemente en el proyecto.",
        aliases: ["historial"],
      },
    },
  },
  {
    id: "git-guide",
    name: "Git guide",
    description:
      "Reviews the Git state and recommends the next safe versioning step.",
    agent: null,
    path: "builtin:git-guide",
    aliases: ["git-guide"],
    i18n: {
      es: {
        name: "Guía de Git",
        description:
          "Revisa el estado de Git y recomienda el siguiente paso seguro.",
        aliases: ["guia-git"],
      },
    },
  },
  {
    id: "branch",
    name: "Parallel draft",
    description:
      "Proposes a safe parallel draft and creates it only after approval.",
    agent: null,
    path: "builtin:branch",
    aliases: ["branch"],
    i18n: {
      es: {
        name: "Borrador paralelo",
        description:
          "Propone un borrador paralelo seguro y lo crea solo con aprobación.",
        aliases: ["rama"],
      },
    },
  },
];

/**
 * Puts the general commands first and drops any kit command with the same
 * canonical id, so the general behavior always wins.
 */
export function mergeGeneralCommands<T extends { commands: KitCommand[] }>(
  catalog: T,
): T {
  const general = new Set(GENERAL_COMMANDS.map((command) => command.id));
  return {
    ...catalog,
    commands: [
      ...GENERAL_COMMANDS,
      ...catalog.commands.filter((command) => !general.has(command.id)),
    ],
  };
}
