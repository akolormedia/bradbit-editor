// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillInfo } from "../types";
import {
  SkillExportPanel,
  SkillExportPanelOptions,
} from "./skillExportPanel";

function skill(overrides: Partial<SkillInfo> = {}): SkillInfo {
  return {
    id: "review",
    name: "Review",
    description: "Review a draft",
    aliases: [],
    i18n: {},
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
    files: ["references/checklist.md"],
    effective: true,
    overriddenBy: null,
    ...overrides,
  };
}

function options(
  overrides: Partial<SkillExportPanelOptions> = {},
): SkillExportPanelOptions {
  return {
    language: "es",
    skill: skill(),
    onCancel: vi.fn(),
    pickFolder: vi.fn(async () => "/tmp/export"),
    pickZip: vi.fn(async () => "/tmp/export/review.zip"),
    exportSkill: vi.fn(async (destination, format) => ({
      path:
        format === "folder" ? `${destination}/review` : destination,
      files: 2,
      bytes: 2048,
    })),
    ...overrides,
  };
}

function mount(opts: SkillExportPanelOptions): SkillExportPanel {
  const panel = new SkillExportPanel(opts);
  document.body.appendChild(panel.element);
  return panel;
}

function query<T extends Element>(panel: SkillExportPanel, id: string): T {
  return panel.element.querySelector<T>(`[data-testid="${id}"]`)!;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("skill export panel (T-3.15.4)", () => {
  it("exports a skill to a folder", async () => {
    const exportSkill = vi.fn(async (destination: string) => ({
      path: `${destination}/review`,
      files: 2,
      bytes: 2048,
    }));
    const panel = mount(options({ exportSkill }));
    expect(panel.element.textContent).toContain("Review");
    expect(panel.element.textContent).toContain("review");

    query<HTMLButtonElement>(panel, "skill-export-folder").click();
    await vi.waitFor(() =>
      expect(exportSkill).toHaveBeenCalledWith("/tmp/export", "folder"),
    );
    await vi.waitFor(() =>
      expect(
        panel.element.querySelector('[data-testid="skill-export-success"]'),
      ).not.toBeNull(),
    );
    expect(panel.element.textContent).toContain(
      "Skill exportada en /tmp/export/review",
    );
    expect(panel.element.textContent).toContain("2 archivos · 2.0 KB");
  });

  it("exports a ZIP with the default file name", async () => {
    const pickZip = vi.fn(async () => "/tmp/export/review.zip");
    const exportSkill = vi.fn(async (destination: string) => ({
      path: destination,
      files: 1,
      bytes: 100,
    }));
    const panel = mount(options({ pickZip, exportSkill }));
    query<HTMLButtonElement>(panel, "skill-export-zip").click();
    await vi.waitFor(() =>
      expect(exportSkill).toHaveBeenCalledWith(
        "/tmp/export/review.zip",
        "zip",
      ),
    );
    expect(pickZip).toHaveBeenCalledWith("review.zip");
  });

  it("shows export errors and allows retrying", async () => {
    const exportSkill = vi.fn(async () => {
      throw new Error("The folder already exists");
    });
    const panel = mount(options({ exportSkill }));
    query<HTMLButtonElement>(panel, "skill-export-folder").click();
    await vi.waitFor(() =>
      expect(
        panel.element.querySelector('[data-testid="skill-export-error"]'),
      ).not.toBeNull(),
    );
    expect(panel.element.textContent).toContain(
      "No se pudo exportar la skill. The folder already exists",
    );
    expect(
      query<HTMLButtonElement>(panel, "skill-export-folder").disabled,
    ).toBe(false);
  });

  it("cancels when idle but not while exporting", async () => {
    let resolveExport: ((value: {
      path: string;
      files: number;
      bytes: number;
    }) => void) | null = null;
    const onCancel = vi.fn();
    const exportSkill = vi.fn(
      () =>
        new Promise<{ path: string; files: number; bytes: number }>(
          (resolve) => {
            resolveExport = resolve;
          },
        ),
    );
    const panel = mount(options({ exportSkill, onCancel }));
    query<HTMLButtonElement>(panel, "skill-export-folder").click();
    await vi.waitFor(() =>
      expect(
        panel.element.querySelector('[data-testid="skill-export-busy"]'),
      ).not.toBeNull(),
    );
    query<HTMLButtonElement>(panel, "skill-export-close").click();
    expect(onCancel).not.toHaveBeenCalled();
    resolveExport!({ path: "/tmp/export/review", files: 1, bytes: 1 });
    await vi.waitFor(() =>
      expect(
        panel.element.querySelector('[data-testid="skill-export-busy"]'),
      ).toBeNull(),
    );
    query<HTMLButtonElement>(panel, "skill-export-close").click();
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
