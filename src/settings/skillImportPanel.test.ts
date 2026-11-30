// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillImportPreview, SkillInfo } from "../types";
import {
  SkillImportPanel,
  SkillImportPanelOptions,
} from "./skillImportPanel";

function skill(overrides: Partial<SkillInfo> = {}): SkillInfo {
  return {
    id: "review",
    name: "Review",
    description: "Review a draft",
    aliases: [],
    i18n: {},
    source: "kit",
    scope: "project",
    path: "/project/.bradbit/skills/review/SKILL.md",
    root: "/project/.bradbit/skills",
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

function preview(overrides: Partial<SkillImportPreview> = {}): SkillImportPreview {
  return {
    source: "/tmp/review",
    sourceKind: "folder",
    label: "review",
    suggestedId: "review",
    name: "Review",
    description: "Review a draft",
    valid: true,
    errors: [],
    warnings: [],
    files: [
      { path: "SKILL.md", size: 100, binary: false, script: false },
      { path: "references/checklist.md", size: 50, binary: false, script: false },
    ],
    totalBytes: 150,
    hasBinary: false,
    ...overrides,
  };
}

function options(
  overrides: Partial<SkillImportPanelOptions> = {},
): SkillImportPanelOptions {
  return {
    language: "es",
    projectAvailable: true,
    skills: [],
    preset: null,
    onCancel: vi.fn(),
    pickFolder: vi.fn(async () => "/tmp/review"),
    pickZip: vi.fn(async () => "/tmp/review.zip"),
    analyze: vi.fn(async () => preview()),
    importSkill: vi.fn(async () => skill()),
    onImported: vi.fn(),
    ...overrides,
  };
}

function mount(opts: SkillImportPanelOptions): SkillImportPanel {
  const panel = new SkillImportPanel(opts);
  document.body.appendChild(panel.element);
  return panel;
}

function query<T extends Element>(panel: SkillImportPanel, id: string): T {
  return panel.element.querySelector<T>(`[data-testid="${id}"]`)!;
}

async function openPreview(
  opts: SkillImportPanelOptions,
): Promise<SkillImportPanel> {
  const panel = mount(opts);
  query<HTMLButtonElement>(panel, "skill-import-folder").click();
  await vi.waitFor(() =>
    expect(
      panel.element.querySelector('[data-testid="skill-import-id"]'),
    ).not.toBeNull(),
  );
  return panel;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("skill import panel (T-3.15.4)", () => {
  it("previews a folder and imports it into the project", async () => {
    const onImported = vi.fn();
    const importSkill = vi.fn(async () => skill({ id: "review" }));
    const panel = await openPreview(
      options({ onImported, importSkill }),
    );

    const id = query<HTMLInputElement>(panel, "skill-import-id");
    expect(id.value).toBe("review");
    expect(query<HTMLSelectElement>(panel, "skill-import-scope").value).toBe(
      "project",
    );
    expect(panel.element.textContent).toContain("Review");
    expect(panel.element.textContent).toContain("2 archivos");
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(false);

    query<HTMLButtonElement>(panel, "skill-import-submit").click();
    await vi.waitFor(() => expect(onImported).toHaveBeenCalledOnce());
    expect(importSkill).toHaveBeenCalledWith({
      source: "/tmp/review",
      scope: "project",
      id: "review",
      strategy: "skip",
    });
  });

  it("warns about third-party scripts and requires confirmation", async () => {
    const importSkill = vi.fn(async () => skill());
    const risky = preview({
      files: [
        { path: "SKILL.md", size: 100, binary: false, script: false },
        { path: "scripts/check.sh", size: 40, binary: false, script: true },
      ],
      totalBytes: 140,
    });
    const panel = await openPreview(
      options({
        analyze: vi.fn(async () => risky),
        importSkill,
      }),
    );

    expect(
      panel.element.querySelector('[data-testid="skill-import-trust"]')
        ?.textContent,
    ).toContain("fuera de Bradbit");
    expect(
      panel.element.querySelector('[data-testid="skill-import-trust"]')
        ?.textContent,
    ).toContain("500 archivos");
    expect(
      panel.element.querySelector('[data-testid="skill-import-script-warning"]')
        ?.textContent,
    ).toContain("Scripts incluidos: 1");
    expect(
      panel.element.querySelector('[data-testid="skill-import-scripts"]')
        ?.textContent,
    ).toContain("no se ejecutan automáticamente");
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(true);

    const confirm = query<HTMLInputElement>(
      panel,
      "skill-import-trust-confirm",
    );
    confirm.checked = true;
    confirm.dispatchEvent(new Event("change", { bubbles: true }));
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(false);

    query<HTMLButtonElement>(panel, "skill-import-submit").click();
    await vi.waitFor(() => expect(importSkill).toHaveBeenCalledOnce());
  });

  it("detects an owned conflict and can replace or rename", async () => {
    const existing = skill({ id: "review" });
    const importSkill = vi.fn(async () => existing);
    const panel = await openPreview(
      options({ skills: [existing], importSkill }),
    );

    expect(
      query<HTMLElement>(panel, "skill-import-conflict").textContent,
    ).toContain("Ya existe una skill");
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(true);

    const strategy = query<HTMLSelectElement>(
      panel,
      "skill-import-strategy",
    );
    const replace = [...strategy.options].find(
      (option) => option.value === "replace",
    )!;
    expect(replace.disabled).toBe(false);

    strategy.value = "replace";
    strategy.dispatchEvent(new Event("change", { bubbles: true }));
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(false);
    query<HTMLButtonElement>(panel, "skill-import-submit").click();
    await vi.waitFor(() =>
      expect(importSkill).toHaveBeenCalledWith({
        source: "/tmp/review",
        scope: "project",
        id: "review",
        strategy: "replace",
      }),
    );
  });

  it("suggests a free ID when renaming", async () => {
    const existing = skill({ id: "review" });
    const importSkill = vi.fn(async () => skill({ id: "review-2" }));
    const panel = await openPreview(
      options({ skills: [existing], importSkill }),
    );

    const strategy = query<HTMLSelectElement>(
      panel,
      "skill-import-strategy",
    );
    strategy.value = "rename";
    strategy.dispatchEvent(new Event("change", { bubbles: true }));
    const id = query<HTMLInputElement>(panel, "skill-import-id");
    expect(id.value).toBe("review-2");
    expect(
      panel.element.querySelector('[data-testid="skill-import-duplicate-name"]')
        ?.textContent,
    ).toContain("mismo nombre");
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(false);

    query<HTMLButtonElement>(panel, "skill-import-submit").click();
    await vi.waitFor(() =>
      expect(importSkill).toHaveBeenCalledWith({
        source: "/tmp/review",
        scope: "project",
        id: "review-2",
        strategy: "rename",
      }),
    );
  });

  it("does not allow replacing a compatibility skill", async () => {
    const existing = skill({
      id: "review",
      source: "opencode",
      path: "/project/.opencode/skills/review/SKILL.md",
      root: "/project/.opencode/skills",
    });
    const panel = await openPreview(options({ skills: [existing] }));

    const strategy = query<HTMLSelectElement>(
      panel,
      "skill-import-strategy",
    );
    const replace = [...strategy.options].find(
      (option) => option.value === "replace",
    )!;
    expect(replace.disabled).toBe(true);
    expect(panel.element.textContent).toContain(
      "La skill existente pertenece a otra herramienta.",
    );
  });

  it("updates an existing owned skill from a preset", async () => {
    const preset = skill({ id: "review" });
    const imported = skill({ id: "review" });
    const importSkill = vi.fn(async () => imported);
    const panel = await openPreview(
      options({
        preset,
        skills: [preset],
        importSkill,
        analyze: vi.fn(async () => preview({ suggestedId: "other" })),
      }),
    );

    const id = query<HTMLInputElement>(panel, "skill-import-id");
    expect(id.value).toBe("review");
    expect(id.disabled).toBe(true);
    expect(query<HTMLSelectElement>(panel, "skill-import-scope").disabled).toBe(
      true,
    );
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").textContent,
    ).toBe("Actualizar");
    expect(
      panel.element.querySelector('[data-testid="skill-import-strategy"]'),
    ).toBeNull();
    expect(panel.element.textContent).toContain(
      "Se reemplazará el contenido de «Review»",
    );
    query<HTMLButtonElement>(panel, "skill-import-submit").click();
    await vi.waitFor(() =>
      expect(importSkill).toHaveBeenCalledWith({
        source: "/tmp/review",
        scope: "project",
        id: "review",
        strategy: "replace",
      }),
    );
  });

  it("shows analyze errors and allows another source", async () => {
    const analyze = vi.fn(async () => {
      throw new Error("Invalid ZIP");
    });
    const panel = mount(options({ analyze }));
    query<HTMLButtonElement>(panel, "skill-import-folder").click();
    await vi.waitFor(() =>
      expect(
        panel.element.querySelector('[data-testid="skill-import-error"]'),
      ).not.toBeNull(),
    );
    expect(panel.element.textContent).toContain(
      "No se pudo leer el paquete. Invalid ZIP",
    );
    expect(
      panel.element.querySelector('[data-testid="skill-import-folder"]'),
    ).not.toBeNull();
  });

  it("validates the target ID and blocks invalid packages", async () => {
    const panel = await openPreview(options());
    const id = query<HTMLInputElement>(panel, "skill-import-id");
    id.value = "Bad ID";
    id.dispatchEvent(new Event("input", { bubbles: true }));
    expect(
      query<HTMLElement>(panel, "skill-import-id-error").hidden,
    ).toBe(false);
    expect(
      query<HTMLButtonElement>(panel, "skill-import-submit").disabled,
    ).toBe(true);

    document.body.innerHTML = "";
    const invalid = await openPreview(
      options({
        analyze: vi.fn(async () =>
          preview({
            valid: false,
            errors: ["Invalid frontmatter"],
            hasBinary: true,
          }),
        ),
      }),
    );
    expect(invalid.element.textContent).toContain("Invalid frontmatter");
    expect(
      query<HTMLButtonElement>(invalid, "skill-import-submit").disabled,
    ).toBe(true);
    expect(invalid.element.textContent).toContain("Incluye archivos binarios.");
  });

  it("goes back to choose another source", async () => {
    const panel = await openPreview(options());
    query<HTMLButtonElement>(panel, "skill-import-back").click();
    expect(
      panel.element.querySelector('[data-testid="skill-import-folder"]'),
    ).not.toBeNull();
    expect(
      panel.element.querySelector('[data-testid="skill-import-id"]'),
    ).toBeNull();
  });

  it("disables project scope when no folder is open", async () => {
    const panel = await openPreview(options({ projectAvailable: false }));
    const scope = query<HTMLSelectElement>(panel, "skill-import-scope");
    expect(scope.value).toBe("global");
    const project = [...scope.options].find(
      (option) => option.value === "project",
    )!;
    expect(project.disabled).toBe(true);
  });
});
