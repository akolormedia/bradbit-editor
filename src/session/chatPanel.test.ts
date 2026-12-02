// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { ChatPanel, ChatPanelOptions } from "./chatPanel";
import { appendUserMessage, chatStarted, chatStarting, initialChatState } from "./chatState";
import { NarrativeEntity } from "../symbols/context";

function missingNarrativeEntity(
  overrides: Partial<NarrativeEntity> = {},
): NarrativeEntity {
  return narrativeEntity({ path: null, hasSheet: false, ...overrides });
}

function narrativeEntity(
  overrides: Partial<NarrativeEntity> = {},
): NarrativeEntity {
  const name = overrides.name ?? "Mara";
  const kind = overrides.kind ?? "character";
  const slug = overrides.slug ?? name.toLowerCase().replace(/\s+/g, "-");
  return {
    key: `${kind}:${slug}`,
    slug,
    name,
    aliases: [],
    kind,
    sourceId: `source.${kind}`,
    path: `bible/${kind}s/${slug}.md`,
    excerpt: `${name} aparece en la historia.`,
    hasSheet: true,
    usedInDocument: true,
    ...overrides,
  };
}

function options(overrides: Partial<ChatPanelOptions> = {}): ChatPanelOptions {
  return {
    language: "es",
    projectName: "mi-guion",
    projectRoot: "/proyecto",
    sessions: [
      { id: "ses_test", title: "Sesión 1", streaming: false, error: false },
    ],
    activeSessionId: "ses_test",
    canCreateSession: true,
    onSend: vi.fn(),
    onStop: vi.fn(),
    onRetry: vi.fn(),
    onOpenSettings: vi.fn(),
    onSelectSession: vi.fn(),
    onCreateSession: vi.fn(),
    onCloseSession: vi.fn(),
    onRenameSession: vi.fn(),
    onOpenToolFile: vi.fn(),
    onPermissionReply: vi.fn(),
    onFormReply: vi.fn(),
    kit: { agents: [], commands: [], skills: [] },
    models: [],
    skills: [],
    projectFiles: [],
    hiddenModels: [],
    recentModels: [],
    onAgentChange: vi.fn(),
    onModelChange: vi.fn(),
    onManageModels: vi.fn(),
    ...overrides,
  };
}

function readyState() {
  return chatStarted(chatStarting(initialChatState), {
    id: "ses_test",
    title: "Bradbit",
  });
}

function multiQuestionForm() {
  return {
    id: "frm_1",
    title: "Questions",
    kind: "question",
    toolId: "tool_q",
    messageId: "msg_q",
    status: "pending" as const,
    answer: null,
    message: null,
    fields: [
      {
        key: "q0",
        title: "Color favorito",
        description: "¿Cuál prefieres?",
        type: "string" as const,
        required: true,
        options: [
          { value: "Rojo", label: "Rojo" },
          { value: "Azul", label: "Azul" },
        ],
        custom: true,
      },
      {
        key: "q1",
        title: "¿Continuar?",
        type: "boolean" as const,
      },
    ],
  };
}

function streamingAssistant(text: string) {
  return {
    ...readyState(),
    streaming: true,
    messages: [
      {
        id: "assistant:msg_stream",
        role: "assistant" as const,
        parts: [{ type: "text" as const, ordinal: 0, text }],
      },
    ],
  };
}

interface ScrollMetrics {
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
}

function mockScrollMetrics(
  element: HTMLElement,
  initial: ScrollMetrics,
  growTo?: number,
): ScrollMetrics {
  const metrics = { ...initial };
  let reads = 0;
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    get: () => {
      reads += 1;
      if (reads > 1 && growTo !== undefined) metrics.scrollHeight = growTo;
      return metrics.scrollHeight;
    },
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    get: () => metrics.clientHeight,
  });
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => metrics.scrollTop,
    set: (value: number) => {
      metrics.scrollTop = Math.max(
        0,
        Math.min(value, metrics.scrollHeight - metrics.clientHeight),
      );
    },
  });
  return metrics;
}

describe("chat panel (T-2.1.1)", () => {
  it("shows the empty state, connection status and composer instructions", () => {
    const panel = new ChatPanel(options());
    expect(panel.element.textContent).toContain("Habla con tu agente");
    expect(panel.element.textContent).toContain("Sin sesión");
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    expect(input.placeholder).toContain("/");
    expect(input.placeholder).toContain("@");
  });

  it("uses the welcome variant without the empty-state card", () => {
    const panel = new ChatPanel(options({ variant: "welcome" }));
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    expect(input.placeholder).toBe("Escribe el brief de tu proyecto…");
    expect(panel.element.querySelector(".chat-empty")).toBeNull();
    expect(panel.element.classList.contains("chat-panel-welcome")).toBe(true);
  });

  it("shows the welcome template control and action", () => {
    const onWelcomeTemplateClick = vi.fn();
    const panel = new ChatPanel(
      options({
        variant: "welcome",
        welcomeTemplateLabel: "Guion Audiovisual",
        onWelcomeTemplateClick,
      }),
    );
    const button = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="welcome-template-button"]',
    )!;
    expect(button.hidden).toBe(false);
    expect(button.textContent).toContain("Guion Audiovisual");
    button.click();
    expect(onWelcomeTemplateClick).toHaveBeenCalledOnce();

    const session = new ChatPanel(options());
    expect(
      session.element.querySelector<HTMLButtonElement>(
        '[data-testid="welcome-template-button"]',
      )!.hidden,
    ).toBe(true);
  });

  it("shows a welcome prompt above the composer", () => {
    const panel = new ChatPanel(options({ variant: "welcome" }));
    const prompt = document.createElement("div");
    prompt.textContent = "¿Plantilla o proyecto en blanco?";
    panel.setWelcomePrompt(prompt);
    const host = panel.element.querySelector<HTMLElement>(
      ".chat-welcome-prompt-host",
    )!;
    expect(host.hidden).toBe(false);
    expect(host.textContent).toContain("¿Plantilla o proyecto en blanco?");

    panel.setWelcomePrompt(null);
    expect(host.hidden).toBe(true);
    expect(host.childElementCount).toBe(0);
  });

  it("renames a session from the tab with Enter and cancels with Escape (T-2.5.3)", () => {
    const onRenameSession = vi.fn();
    const panel = new ChatPanel(options({ onRenameSession }));
    panel.update(readyState());

    const tab = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="session-tab-ses_test"]',
    )!;
    tab.click();
    tab.click();
    const input = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="session-rename-ses_test"]',
    )!;
    expect(input).not.toBeNull();

    input.value = "Guion principal";
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(onRenameSession).toHaveBeenCalledWith("ses_test", "Guion principal");
    expect(
      panel.element.querySelector('[data-testid="session-rename-ses_test"]'),
    ).toBeNull();

    tab.click();
    tab.click();
    const cancelled = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="session-rename-ses_test"]',
    )!;
    cancelled.value = "No guardar";
    cancelled.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(onRenameSession).toHaveBeenCalledTimes(1);

    tab.click();
    tab.click();
    const empty = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="session-rename-ses_test"]',
    )!;
    empty.value = "   ";
    empty.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(onRenameSession).toHaveBeenCalledTimes(1);
  });

  it("sends the composer text with the send button and Enter", () => {
    const onSend = vi.fn();
    const panel = new ChatPanel(options({ onSend }));
    panel.update(readyState());

    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    const send = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-send"]',
    )!;
    input.value = "Escribe una escena";
    input.dispatchEvent(new Event("input"));
    expect(send.disabled).toBe(false);

    send.click();
    expect(onSend).toHaveBeenCalledWith("Escribe una escena", []);

    onSend.mockClear();
    input.value = "Otra idea";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onSend).toHaveBeenCalledWith("Otra idea", []);

    onSend.mockClear();
    input.value = "con salto";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey: true }),
    );
    expect(onSend).not.toHaveBeenCalled();
  });

  it("switches to Stop while streaming and never loses the draft on updates", () => {
    const onStop = vi.fn();
    const panel = new ChatPanel(options({ onStop }));
    const streaming = appendUserMessage(readyState(), "Hola");
    panel.update(streaming);

    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "borrador";
    panel.update({ ...streaming, streaming: true });
    expect(input.value).toBe("borrador");

    const stop = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-stop"]',
    )!;
    expect(stop.hidden).toBe(false);
    expect(
      panel.element.querySelector<HTMLButtonElement>('[data-testid="chat-send"]')!
        .hidden,
    ).toBe(true);
    stop.click();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("renders user messages as markdown", () => {
    const panel = new ChatPanel(options());
    const state = appendUserMessage(
      readyState(),
      "**Hola** con `código`",
    );
    panel.update(state);
    const bubbles = panel.element.querySelectorAll(".chat-message-user .chat-message-markdown");
    expect(bubbles).toHaveLength(1);
    expect(bubbles[0].querySelector("strong")?.textContent).toBe("Hola");
    expect(bubbles[0].querySelector("code")?.textContent).toBe("código");
  });

  it("renders user and assistant messages, errors and the retry action", () => {
    const onRetry = vi.fn();
    const panel = new ChatPanel(options({ onRetry }));
    let state = appendUserMessage(readyState(), "Hola");
    state = {
      ...state,
      messages: [
        ...state.messages,
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "text",
              ordinal: 0,
              text: "Hola, ¿en qué trabajamos?",
            },
          ],
        },
      ],
      streaming: false,
      error: "Sin ruta al modelo",
    };
    panel.update(state);

    expect(panel.element.textContent).toContain("Tú");
    expect(panel.element.textContent).toContain("Agente");
    expect(panel.element.textContent).toContain("Hola, ¿en qué trabajamos?");
    expect(panel.element.textContent).toContain("Sin ruta al modelo");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-retry"]')
      ?.click();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("offers a direct settings action for missing provider/model errors (T-3.1.8)", () => {
    const onOpenSettings = vi.fn();
    const panel = new ChatPanel(options({ onOpenSettings }));
    panel.update({
      ...readyState(),
      status: "error",
      error: "The Bradbit agent runtime has no models available.",
      errorAction: "models",
    });

    const settings = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-error-settings"]',
    )!;
    expect(settings.hidden).toBe(false);
    settings.click();
    expect(onOpenSettings).toHaveBeenCalledOnce();

    panel.update({
      ...readyState(),
      status: "error",
      error: "Unexpected failure",
      errorAction: null,
    });
    expect(settings.hidden).toBe(true);
  });

  it("renders assistant text as Markdown (T-2.5.1)", () => {
    const panel = new ChatPanel(options());
    let state = appendUserMessage(readyState(), "Hola");
    state = {
      ...state,
      messages: [
        ...state.messages,
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "text",
              ordinal: 0,
              text: "**Negrita** y `código`",
            },
          ],
        },
      ],
      streaming: false,
    };
    panel.update(state);

    const bubble = panel.element.querySelector(
      ".chat-message-assistant .chat-message-markdown",
    ) as HTMLElement | null;
    expect(bubble).not.toBeNull();
    expect(bubble?.querySelector("strong")?.textContent).toBe("Negrita");
    expect(bubble?.querySelector("code")?.textContent).toBe("código");
  });

  it("renders session tabs, creates and switches sessions (T-2.1.2)", () => {
    const onSelectSession = vi.fn();
    const onCreateSession = vi.fn();
    const panel = new ChatPanel(
      options({
        sessions: [
          { id: "ses_a", title: "Sesión 1", streaming: false, error: false },
          { id: "ses_b", title: "Sesión 2", streaming: false, error: false },
        ],
        activeSessionId: "ses_a",
        onSelectSession,
        onCreateSession,
      }),
    );

    expect(panel.element.textContent).toContain("Sesión 1");
    expect(panel.element.textContent).toContain("Sesión 2");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="session-tab-ses_b"]')
      ?.click();
    expect(onSelectSession).toHaveBeenCalledWith("ses_b");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="session-new"]')
      ?.click();
    expect(onCreateSession).toHaveBeenCalledOnce();
  });

  it("closes a non-last session and keeps drafts per tab", () => {
    const onCloseSession = vi.fn();
    const panel = new ChatPanel(
      options({
        sessions: [
          { id: "ses_a", title: "Sesión 1", streaming: false, error: false },
          { id: "ses_b", title: "Sesión 2", streaming: false, error: false },
        ],
        activeSessionId: "ses_a",
        onCloseSession,
      }),
    );
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "borrador A";
    input.dispatchEvent(new Event("input"));

    panel.update(readyState(), {
      activeSessionId: "ses_b",
      sessions: [
        { id: "ses_a", title: "Sesión 1", streaming: false, error: false },
        { id: "ses_b", title: "Sesión 2", streaming: false, error: false },
      ],
    });
    expect(input.value).toBe("");
    input.value = "borrador B";
    input.dispatchEvent(new Event("input"));

    panel.update(readyState(), {
      activeSessionId: "ses_a",
      sessions: [
        { id: "ses_a", title: "Sesión 1", streaming: false, error: false },
        { id: "ses_b", title: "Sesión 2", streaming: false, error: false },
      ],
    });
    expect(input.value).toBe("borrador A");

    panel.element
      .querySelector<HTMLElement>('[data-testid="session-close-ses_b"]')
      ?.click();
    expect(onCloseSession).toHaveBeenCalledWith("ses_b");
  });

  it("renders tool calls, opens files and shows diffs for edits (T-2.1.3)", () => {
    const onOpenToolFile = vi.fn();
    const panel = new ChatPanel(options({ onOpenToolFile }));
    const state = readyState();
    panel.update({
      ...state,
      messages: [
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "text",
              ordinal: 0,
              text: "Voy a editarlo.",
            },
            {
              type: "tool",
              tool: {
                id: "tool_1",
                name: "edit",
                status: "completed",
                input: { path: "notas.md", internalJson: "NO_MOSTRAR" },
                output: "Editado",
                error: "",
                executed: true,
                files: ["/proyecto/notas.md"],
                answers: [],
              },
            },
          ],
        },
      ],
    });

    expect(panel.element.textContent).toContain("Editó notas.md");
    expect(panel.element.textContent).not.toContain("/proyecto/notas.md");
    const toggle = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="tool-toggle-tool_1"]',
    )!;
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.element.textContent).toContain("Resultado");
    expect(panel.element.textContent).not.toContain("NO_MOSTRAR");
    expect(panel.element.querySelector(".chat-tool-markdown")).not.toBeNull();

    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="tool-file-tool_1-0"]')
      ?.click();
    expect(onOpenToolFile).toHaveBeenCalledWith(
      "/proyecto/notas.md",
      true,
    );
  });

  it("shows step-by-step progress for files the agent writes (T-3.14.2)", () => {
    const panel = new ChatPanel(options());
    const tool = {
      id: "tool_write",
      name: "write",
      status: "streaming" as const,
      input: { path: "script/capitulo-1.fountain" },
      output: "",
      error: "",
      executed: false,
      files: ["/proyecto/script/capitulo-1.fountain"],
      answers: [],
    };
    const state = (status: "streaming" | "running" | "completed") => ({
      ...readyState(),
      messages: [
        {
          id: "assistant:msg_write",
          role: "assistant" as const,
          parts: [{ type: "tool" as const, tool: { ...tool, status } }],
        },
      ],
    });

    panel.update(state("streaming"));
    expect(panel.element.textContent).toContain(
      "Preparando script/capitulo-1.fountain",
    );
    expect(
      panel.element.querySelector('[data-testid="tool-state-tool_write"]')
        ?.textContent,
    ).toBe("Trabajando");

    panel.update(state("running"));
    expect(panel.element.textContent).toContain(
      "Escribiendo script/capitulo-1.fountain",
    );

    panel.update(state("completed"));
    expect(panel.element.textContent).toContain(
      "Escribió script/capitulo-1.fountain",
    );
    expect(
      panel.element.querySelector('[data-testid="tool-state-tool_write"]')
        ?.textContent,
    ).toBe("Guardado");
  });

  it("shows the patch text while its input streams (T-3.14.4)", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      messages: [
        {
          id: "assistant:msg_patch",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_patch",
                name: "patch",
                status: "running",
                input: { path: "cap.md" },
                partialInput:
                  '{"patchText":"*** Begin Patch\\n*** Update File: cap.md\\n@@\\n-Viejo\\n+Nuevo"}',
                output: "",
                error: "",
                executed: false,
                files: ["/proyecto/cap.md"],
                answers: [],
              },
            },
          ],
        },
      ],
    });
    const preview = panel.element.querySelector<HTMLElement>(
      '[data-testid="tool-patch-preview-tool_patch"]',
    )!;
    expect(preview.textContent).toContain("*** Update File: cap.md");
    expect(preview.textContent).toContain("+Nuevo");
    expect(panel.element.textContent).toContain("Parche en vivo");
  });

  it("chooses Markdown, Fountain or plain rendering for tool results", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      messages: [
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_md",
                name: "read",
                status: "completed",
                input: {},
                output: "**Negrita** y `código`",
                error: "",
                executed: true,
                files: ["/proyecto/notas.md"],
                answers: [],
              },
            },
            {
              type: "tool",
              tool: {
                id: "tool_fountain",
                name: "read",
                status: "completed",
                input: {},
                output: "INT. CASA - DÍA\n\nANA\nHola.",
                error: "",
                executed: true,
                files: ["/proyecto/script/acto.fountain"],
                answers: [],
              },
            },
            {
              type: "tool",
              tool: {
                id: "tool_text",
                name: "shell",
                status: "completed",
                input: {},
                output: "línea uno\nlínea dos",
                error: "",
                executed: true,
                files: ["/proyecto/logs/app.txt"],
                answers: [],
              },
            },
          ],
        },
      ],
      streaming: false,
    });

    for (const id of ["tool_md", "tool_fountain", "tool_text"]) {
      panel.element
        .querySelector<HTMLButtonElement>(`[data-testid="tool-toggle-${id}"]`)!
        .click();
    }

    expect(
      panel.element.querySelector('[data-testid="tool-tool_md"] .chat-tool-markdown strong')
        ?.textContent,
    ).toBe("Negrita");
    expect(
      panel.element.querySelector(
        '[data-testid="tool-tool_fountain"] .chat-fountain-scene',
      )?.textContent,
    ).toContain("INT. CASA");
    expect(
      panel.element.querySelector('[data-testid="tool-tool_fountain"] .chat-fountain-character')
        ?.textContent,
    ).toBe("ANA");
    expect(
      panel.element.querySelector('[data-testid="tool-tool_text"] .chat-tool-pre')
        ?.textContent,
    ).toContain("línea dos");
    expect(
      panel.element.querySelector('[data-testid="tool-tool_text"] .chat-tool-markdown'),
    ).toBeNull();
  });

  it("separates the read action from line-numbered results", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      messages: [
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_read",
                name: "read",
                status: "completed",
                input: {},
                output:
                  "Read file\n/proyecto/guion/acto-1.fountain, lines 50-53\n50:\n51: CORTE A:\n52:\n53: INT. CASA / ANTE-SALA - DÍA",
                error: "",
                executed: true,
                files: ["/proyecto/guion/acto-1.fountain"],
                answers: [],
              },
            },
          ],
        },
      ],
      streaming: false,
    });
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="tool-toggle-tool_read"]')!
      .click();

    expect(
      panel.element.querySelector(".chat-tool-action")?.textContent,
    ).toBe("guion/acto-1.fountain · 50–53");
    expect(
      panel.element.querySelector(".chat-fountain-scene")?.textContent,
    ).toBe("INT. CASA / ANTE-SALA - DÍA");
    expect(panel.element.querySelector(".chat-tool-markdown")).toBeNull();
    expect(panel.element.textContent).not.toContain("Read file");
  });

  it("renders line-numbered Markdown read results", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      messages: [
        {
          id: "assistant:msg_a",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_md_read",
                name: "read",
                status: "completed",
                input: {},
                output:
                  "Read file\n/proyecto/estructura/metodo.md, lines 1-2\n1: # Método elegido\n2: **Texto claro**",
                error: "",
                executed: true,
                files: ["/proyecto/estructura/metodo.md"],
                answers: [],
              },
            },
          ],
        },
      ],
      streaming: false,
    });
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="tool-toggle-tool_md_read"]')!
      .click();

    expect(
      panel.element.querySelector(".chat-tool-markdown h1")?.textContent,
    ).toBe("Método elegido");
    expect(
      panel.element.querySelector(".chat-tool-markdown strong")?.textContent,
    ).toBe("Texto claro");
    expect(panel.element.textContent).not.toContain("1: # Método");
  });

  it("renders permission cards and sends allow/reject decisions (T-2.1.3)", () => {
    const onPermissionReply = vi.fn();
    const panel = new ChatPanel(options({ onPermissionReply }));
    panel.update({
      ...readyState(),
      permissions: [
        {
          id: "per_1",
          action: "edit",
          resources: ["notas.md"],
          save: ["*"],
          message: "",
          toolId: "tool_1",
          status: "pending",
        },
      ],
    });

    expect(panel.element.textContent).toContain("El agente solicita permiso");
    expect(panel.element.textContent).toContain("edit · notas.md");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="permission-always-per_1"]')
      ?.click();
    expect(onPermissionReply).toHaveBeenCalledWith("per_1", "always");

    panel.update({
      ...readyState(),
      permissions: [
        {
          id: "per_1",
          action: "edit",
          resources: ["notas.md"],
          save: ["*"],
          message: "",
          toolId: "tool_1",
          status: "allowed",
        },
      ],
    });
    expect(
      panel.element.querySelector('[data-testid="permission-per_1"]'),
    ).toBeNull();
  });

  it("shows context usage in the header (T-2.1.3)", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      tokens: {
        input: 1200,
        output: 300,
        reasoning: 100,
        cacheRead: 800,
        cacheWrite: 0,
      },
    });
    const context = panel.element.querySelector<HTMLElement>(
      ".session-context",
    )!;
    expect(context.hidden).toBe(false);
    expect(context.textContent).toContain("2.0k");
    expect(context.textContent).toContain("contexto");
    expect(context.title).toContain("Entrada 1.2k");
  });

  it("walks through question forms one by one and submits after review (T-3.10.13)", () => {
    const onFormReply = vi.fn();
    const panel = new ChatPanel(options({ onFormReply }));
    panel.update({ ...readyState(), forms: [multiQuestionForm()] });

    expect(panel.element.textContent).toContain("El agente tiene una pregunta");
    expect(panel.element.textContent).toContain("Pregunta 1 de 2");
    expect(panel.element.textContent).toContain("Color favorito");
    expect(panel.element.textContent).not.toContain("¿Continuar?");

    const next = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="form-next-frm_1"]',
    )!;
    expect(next.disabled).toBe(true);

    const azul = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_1-q0-Azul"]',
    )!;
    azul.checked = true;
    azul.dispatchEvent(new Event("change"));
    expect(
      azul.closest(".chat-form-option")?.classList.contains("selected"),
    ).toBe(true);
    expect(next.disabled).toBe(false);
    next.click();

    expect(panel.element.textContent).toContain("Pregunta 2 de 2");
    expect(panel.element.textContent).toContain("¿Continuar?");
    expect(panel.element.textContent).not.toContain("Color favorito");
    const continueInput = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_1-q1"]',
    )!;
    continueInput.checked = true;
    continueInput.dispatchEvent(new Event("change"));

    const review = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="form-next-frm_1"]',
    )!;
    expect(review.textContent).toBe("Revisar respuestas");
    review.click();

    expect(panel.element.textContent).toContain("Revisa tus respuestas");
    expect(panel.element.textContent).toContain("Azul");
    expect(panel.element.textContent).toContain("Sí");
    const submit = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="form-submit-frm_1"]',
    )!;
    expect(submit.disabled).toBe(false);

    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-edit-frm_1-q1"]')
      ?.click();
    expect(panel.element.textContent).toContain("Pregunta 2 de 2");
    expect(
      panel.element.querySelector('[data-testid="form-input-frm_1-q1"]'),
    ).not.toBeNull();

    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-next-frm_1"]')
      ?.click();
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-submit-frm_1"]')
      ?.click();
    expect(onFormReply).toHaveBeenCalledWith("frm_1", {
      q0: "Azul",
      q1: true,
    });
  });

  it("shows custom and optional answers in the review (T-3.10.13)", () => {
    const onFormReply = vi.fn();
    const panel = new ChatPanel(options({ onFormReply }));
    panel.update({
      ...readyState(),
      forms: [
        {
          id: "frm_2",
          title: "Questions",
          kind: "question",
          toolId: null,
          messageId: null,
          status: "pending",
          answer: null,
          message: null,
          fields: [
            {
              key: "q0",
              title: "Color",
              type: "string",
              required: true,
              options: [{ value: "Rojo", label: "Rojo" }],
              custom: true,
            },
            {
              key: "q1",
              title: "Notas",
              type: "string",
            },
          ],
        },
      ],
    });
    const custom = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_2-q0-custom"]',
    )!;
    custom.value = "Verde";
    custom.dispatchEvent(new Event("input"));
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-next-frm_2"]')
      ?.click();
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-next-frm_2"]')
      ?.click();

    expect(panel.element.textContent).toContain("Verde");
    expect(panel.element.textContent).toContain("Sin respuesta");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-submit-frm_2"]')
      ?.click();
    expect(onFormReply).toHaveBeenCalledWith("frm_2", { q0: "Verde" });
  });

  it("keeps the current question when the chat re-renders (T-3.10.13)", () => {
    const panel = new ChatPanel(options());
    const state = { ...readyState(), forms: [multiQuestionForm()] };
    panel.update(state);
    panel.element
      .querySelector<HTMLInputElement>(
        '[data-testid="form-input-frm_1-q0-Azul"]',
      )!
      .dispatchEvent(new Event("change"));
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-next-frm_1"]')
      ?.click();

    panel.update({
      ...state,
      messages: [
        {
          id: "assistant:msg_next",
          role: "assistant",
          parts: [{ type: "text", ordinal: 0, text: "Sigo esperando." }],
        },
      ],
    });

    expect(panel.element.textContent).toContain("Pregunta 2 de 2");
    expect(
      panel.element.querySelector('[data-testid="form-input-frm_1-q1"]'),
    ).not.toBeNull();
  });

  it("accepts a free-text answer and shows answered forms", () => {
    const onFormReply = vi.fn();
    const panel = new ChatPanel(options({ onFormReply }));
    const baseForm = {
      id: "frm_1",
      title: "Questions",
      kind: "question",
      toolId: null,
      messageId: null,
      status: "pending" as const,
      answer: null,
      message: null,
      fields: [
        {
          key: "q0",
          title: "Color favorito",
          type: "string" as const,
          required: true,
          options: [{ value: "Rojo", label: "Rojo" }],
          custom: true,
        },
      ],
    };
    panel.update({ ...readyState(), forms: [baseForm] });

    const rojo = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_1-q0-Rojo"]',
    )!;
    rojo.checked = true;
    rojo.dispatchEvent(new Event("change"));
    expect(
      rojo.closest(".chat-form-option")?.classList.contains("selected"),
    ).toBe(true);

    const custom = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_1-q0-custom"]',
    )!;
    custom.value = "Verde";
    custom.dispatchEvent(new Event("input"));
    expect(rojo.checked).toBe(false);
    expect(
      rojo.closest(".chat-form-option")?.classList.contains("selected"),
    ).toBe(false);
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="form-submit-frm_1"]')
      ?.click();
    expect(onFormReply).toHaveBeenCalledWith("frm_1", { q0: "Verde" });

    panel.update({
      ...readyState(),
      forms: [
        {
          ...baseForm,
          status: "answered",
          answer: { q0: "Rojo" },
        },
      ],
    });
    expect(panel.element.textContent).toContain("Respondida");
    const answered = panel.element.querySelector<HTMLElement>(
      '[data-testid="form-answer-frm_1"]',
    )!;
    expect(answered.textContent).toContain("Color favorito");
    expect(answered.textContent).toContain("Rojo");
    const selected = answered.querySelectorAll(".chat-question-option.selected");
    expect(selected).toHaveLength(1);
    expect(selected[0].textContent).toContain("Rojo");
  });

  it("supports multiple choices with a custom answer", () => {
    const onFormReply = vi.fn();
    const panel = new ChatPanel(options({ onFormReply }));
    panel.update({
      ...readyState(),
      forms: [
        {
          id: "frm_multi",
          title: "Questions",
          kind: "question",
          toolId: null,
          messageId: null,
          status: "pending",
          answer: null,
          message: null,
          fields: [
            {
              key: "q0",
              title: "Géneros",
              type: "multiselect",
              required: true,
              options: [
                { value: "Drama", label: "Drama" },
                { value: "Comedia", label: "Comedia" },
              ],
              custom: true,
            },
          ],
        },
      ],
    });

    const drama = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_multi-q0-Drama"]',
    )!;
    drama.checked = true;
    drama.dispatchEvent(new Event("change"));
    expect(
      drama.closest(".chat-form-option")?.classList.contains("selected"),
    ).toBe(true);

    const custom = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_multi-q0-custom"]',
    )!;
    custom.value = "Terror";
    custom.dispatchEvent(new Event("input"));

    panel.element
      .querySelector<HTMLButtonElement>(
        '[data-testid="form-submit-frm_multi"]',
      )
      ?.click();
    expect(onFormReply).toHaveBeenCalledWith("frm_multi", {
      q0: ["Drama", "Terror"],
    });
  });

  it("renders question tool calls as friendly options with the chosen answer (T-2.5.8)", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      messages: [
        {
          id: "msg_q",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_q",
                name: "question",
                status: "completed",
                input: {
                  questions: [
                    {
                      header: "Siguiente paso",
                      question: "¿Qué quieres hacer ahora?",
                      options: [
                        {
                          label: "Revisar Ep.1",
                          description: "Leer el borrador y dar notas",
                        },
                        {
                          label: "Pausar",
                          description: "Dejar aquí por ahora",
                        },
                      ],
                    },
                  ],
                },
                output:
                  'User has answered your questions: "¿Qué quieres hacer ahora?"="Pausar".',
                error: "",
                executed: false,
                files: [],
                answers: [["Pausar"]],
              },
            },
          ],
        },
      ],
    });

    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="tool-toggle-tool_q"]')
      ?.click();
    const card = panel.element.querySelector<HTMLElement>(
      '[data-testid="tool-question-tool_q"]',
    )!;
    expect(card.textContent).toContain("¿Qué quieres hacer ahora?");
    expect(card.textContent).toContain("Revisar Ep.1");
    expect(card.textContent).toContain("Pausar");
    expect(card.textContent).not.toContain('"questions"');
    expect(card.textContent).not.toContain("User has answered");
    const selected = card.querySelectorAll(".chat-question-option.selected");
    expect(selected).toHaveLength(1);
    expect(selected[0].textContent).toContain("Pausar");
  });

  it("shows the current model and effort and filters the model picker (T-2.2.3)", () => {
    const onModelChange = vi.fn();
    const panel = new ChatPanel(
      options({
        models: [
          {
            id: "hy4",
            name: "Hy4",
            providerId: "opencode-go",
            variants: ["high", "max"],
          },
          {
            id: "gpt-5",
            name: "GPT-5",
            providerId: "openai",
            variants: ["none"],
          },
        ],
        onModelChange,
      }),
    );
    panel.update({ ...readyState(), model: "opencode-go/hy4#max" });

    const modelButton = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-model-button"]',
    )!;
    expect(modelButton.textContent).toContain("OpenCode Go");
    expect(modelButton.textContent).toContain("Hy4");
    const effortButton = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-effort-button"]',
    )!;
    expect(effortButton.textContent).toContain("Max");

    modelButton.click();
    expect(
      panel.element.querySelector<HTMLElement>(".chat-model-popover")?.hidden,
    ).toBe(false);
    const search = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="chat-model-search"]',
    )!;
    search.value = "gpt";
    search.dispatchEvent(new Event("input"));
    expect(
      panel.element.querySelector('[data-testid="chat-model-row-openai-gpt-5"]'),
    ).not.toBeNull();
    panel.element
      .querySelector<HTMLButtonElement>(
        '[data-testid="chat-model-row-openai-gpt-5"]',
      )
      ?.click();
    expect(onModelChange).toHaveBeenCalledWith("openai", "gpt-5", undefined);

    panel.update({ ...readyState(), model: "opencode-go/hy4#max" });
    effortButton.click();
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-effort-row-high"]')
      ?.click();
    expect(onModelChange).toHaveBeenCalledWith(
      "opencode-go",
      "hy4",
      "high",
    );
  });

  it("groups models by provider and collapses secondary providers", () => {
    const panel = new ChatPanel(
      options({
        models: [
          {
            id: "deepseek-flash",
            name: "DeepSeek Flash",
            providerId: "deepseek",
            variants: [],
          },
          {
            id: "deepseek-chat",
            name: "DeepSeek Chat",
            providerId: "deepseek",
            variants: [],
          },
          {
            id: "free-model",
            name: "Free Model",
            providerId: "openrouter",
            variants: [],
          },
        ],
      }),
    );
    panel.update({
      ...readyState(),
      model: "deepseek/deepseek-flash",
    });
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-model-button"]')
      ?.click();

    expect(
      panel.element.querySelector(
        '[data-testid="chat-model-row-deepseek-deepseek-flash"]',
      ),
    ).not.toBeNull();
    expect(
      panel.element.querySelector(
        '[data-testid="chat-model-row-openrouter-free-model"]',
      ),
    ).toBeNull();
    const openrouter = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-model-provider-openrouter"]',
    )!;
    expect(openrouter.textContent).toContain("1");
    openrouter.click();
    expect(
      panel.element.querySelector(
        '[data-testid="chat-model-row-openrouter-free-model"]',
      ),
    ).not.toBeNull();
  });

  it("hides disabled models and shows recent models (T-2.2.3)", () => {
    const panel = new ChatPanel(
      options({
        models: [
          {
            id: "hy4",
            name: "Hy4",
            providerId: "opencode-go",
            variants: ["max"],
          },
          {
            id: "gpt-5",
            name: "GPT-5",
            providerId: "openai",
            variants: [],
          },
        ],
        hiddenModels: ["openai/gpt-5"],
        recentModels: ["opencode-go/hy4"],
      }),
    );
    panel.update({ ...readyState(), model: "opencode-go/hy4#max" });
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-model-button"]')
      ?.click();
    expect(panel.element.textContent).toContain("Recientes");
    expect(
      panel.element.querySelector('[data-testid="chat-model-row-openai-gpt-5"]'),
    ).toBeNull();
    expect(
      panel.element.querySelector('[data-testid="chat-model-row-opencode-go-hy4"]'),
    ).not.toBeNull();
  });

  it("opens the plus menu with files, commands, agents and model settings (T-2.2.3)", () => {
    const onAgentChange = vi.fn();
    const onManageModels = vi.fn();
    const panel = new ChatPanel(
      options({
        kit: {
          agents: [
            {
              id: "guionista",
              name: "guionista",
              description: "Escribe",
              path: ".opencode/agents/guionista.md",
            },
          ],
          commands: [],
          skills: [],
        },
        onAgentChange,
        onManageModels,
      }),
    );
    panel.update(readyState());
    const plus = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-plus"]',
    )!;
    plus.click();
    expect(panel.element.textContent).toContain("Archivo de contexto");
    expect(panel.element.textContent).toContain("Comando");
    expect(panel.element.textContent).toContain("Agente del kit");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="composer-agent-guionista"]')
      ?.click();
    expect(onAgentChange).toHaveBeenCalledWith("guionista");

    plus.click();
    panel.element
      .querySelector<HTMLButtonElement>(
        '[data-testid="composer-plus-manage-models"]',
      )
      ?.click();
    expect(onManageModels).toHaveBeenCalledOnce();
  });

  it("shows localized agent labels but switches with the canonical id", () => {
    const onAgentChange = vi.fn();
    const panel = new ChatPanel(
      options({
        kit: {
          agents: [
            {
              id: "screenwriter",
              name: "Screenwriter",
              description: "Writes scenes",
              path: ".bradbit/agents/screenwriter.md",
              i18n: {
                es: {
                  name: "Guionista",
                  description: "Escribe escenas",
                },
              },
            },
          ],
          commands: [],
          skills: [],
        },
        onAgentChange,
      }),
    );
    panel.update(readyState());
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-plus"]')
      ?.click();
    expect(panel.element.textContent).toContain("Guionista");
    panel.element
      .querySelector<HTMLButtonElement>(
        '[data-testid="composer-agent-screenwriter"]',
      )
      ?.click();
    expect(onAgentChange).toHaveBeenCalledWith("screenwriter");
  });

  it("localizes slash command labels and inserts the canonical id", () => {
    const panel = new ChatPanel(
      options({
        kit: {
          agents: [],
          commands: [
            {
              id: "scene",
              name: "Scene",
              description: "Write a scene",
              agent: "screenwriter",
              path: ".bradbit/commands/scene.md",
              i18n: {
                es: {
                  name: "Escena",
                  description: "Escribe una escena",
                  aliases: ["escena"],
                },
              },
            },
          ],
          skills: [],
        },
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "/esc";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));

    expect(panel.element.textContent).toContain("/Escena");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("/scene ");
  });

  it("completes slash commands without sending the message (T-2.2.2)", () => {
    const onSend = vi.fn();
    const panel = new ChatPanel(
      options({
        onSend,
        kit: {
          agents: [],
          commands: [
            {
              id: "escena",
              name: "escena",
              description: "Escribe una escena",
              agent: "guionista",
              path: ".opencode/commands/escena.md",
            },
          ],
          skills: [],
        },
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "/esc";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));

    expect(panel.element.textContent).toContain("/escena");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("/escena ");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("completes @ file mentions from the composer and the attach button", () => {
    const panel = new ChatPanel(
      options({
        projectFiles: [{ path: "notas.md", name: "notas.md" }],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "@not";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    expect(panel.element.textContent).toContain("notas.md");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("@notas.md ");

    input.value = "hola";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-plus"]')
      ?.click();
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="composer-plus-file"]')
      ?.click();
    expect(input.value).toBe("hola @");
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="composer-option-0"]')
      ?.click();
    expect(input.value).toBe("hola @notas.md ");
  });

  it("completes @skill mentions and marks inactive skills", () => {
    const panel = new ChatPanel(
      options({
        skills: [
          {
            id: "review",
            name: "Revisión de borrador",
            description: "Revisa continuidad y ritmo.",
            aliases: [],
            active: true,
          },
          {
            id: "release",
            name: "Release",
            description: "Prepara una versión.",
            aliases: [],
            active: false,
          },
        ],
        projectFiles: [{ path: "review-notes.md", name: "review-notes.md" }],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;

    input.value = "@rev";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    const first = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="composer-option-0"]',
    )!;
    expect(first.dataset.kind).toBe("skill");
    expect(first.textContent).toContain("@review");
    expect(first.textContent).toContain("Skill");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("@review ");

    input.value = "@rel";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    const release = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="composer-option-0"]',
    )!;
    expect(release.textContent).toContain("@release");
    expect(release.textContent).toContain("Inactiva");
  });

  it("completes @entity mentions with sections and kind badges", () => {
    const mara = narrativeEntity({ name: "Mara" });
    const casa = narrativeEntity({
      name: "Casa de las Mareas",
      kind: "location",
      path: "bible/locations/casa.md",
    });
    const panel = new ChatPanel(
      options({
        getNarrativeContext: () => [mara, casa],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;

    input.value = "@mar";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    expect(panel.element.textContent).toContain("Contexto narrativo");
    const maraOption = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="composer-option-0"]',
    )!;
    expect(maraOption.dataset.kind).toBe("entity");
    expect(maraOption.textContent).toContain("@mara");
    expect(maraOption.textContent).toContain("Personaje");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("@mara ");

    input.value = "@casa";
    input.setSelectionRange(5, 5);
    input.dispatchEvent(new Event("input"));
    const casaOption = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="composer-option-0"]',
    )!;
    expect(casaOption.textContent).toContain("@casa-de-las-mareas");
    expect(casaOption.textContent).toContain("Lugar");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("@casa-de-las-mareas ");
  });

  it("qualifies an entity mention that collides with a skill", () => {
    const panel = new ChatPanel(
      options({
        skills: [
          {
            id: "mara",
            name: "Mara skill",
            description: "",
            aliases: [],
            active: true,
          },
        ],
        narrativeContext: [narrativeEntity({ name: "Mara" })],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;

    input.value = "@mar";
    input.setSelectionRange(4, 4);
    input.dispatchEvent(new Event("input"));
    const optionsEls = panel.element.querySelectorAll<HTMLButtonElement>(
      '[data-testid^="composer-option-"]',
    );
    expect(optionsEls[0].dataset.kind).toBe("skill");
    expect(optionsEls[1].dataset.kind).toBe("entity");
    optionsEls[1].click();
    expect(input.value).toBe("@character/mara ");
  });

  it("sends resolved entity refs and shows them in the user history", () => {
    const onSend = vi.fn();
    const mara = narrativeEntity({ name: "Mara" });
    const panel = new ChatPanel(
      options({ onSend, narrativeContext: [mara] }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    const send = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-send"]',
    )!;

    input.value = "Habla con @mara";
    input.dispatchEvent(new Event("input"));
    send.click();
    expect(onSend).toHaveBeenCalledWith("Habla con @mara", [
      {
        key: "character:mara",
        slug: "mara",
        name: "Mara",
        kind: "character",
        path: "bible/characters/mara.md",
        sourceId: "source.character",
        hasSheet: true,
        aliases: [],
        excerpt: "Mara aparece en la historia.",
      },
    ]);

    const state = appendUserMessage(
      readyState(),
      "Habla con @mara",
      [],
      [
        {
          key: "character:mara",
          slug: "mara",
          name: "Mara",
          kind: "character",
          path: "bible/characters/mara.md",
          sourceId: "source.character",
          hasSheet: true,
          aliases: [],
          excerpt: "Mara aparece en la historia.",
        },
      ],
    );
    panel.update(state);
    const chip = panel.element.querySelector(
      '[data-testid^="message-entity-"]',
    );
    expect(chip?.textContent).toContain("Mara · Personaje");
  });

  it("shows a missing-sheet tip and fills the composer without sending", () => {
    const onSend = vi.fn();
    const panel = new ChatPanel(
      options({
        onSend,
        narrativeContext: [missingNarrativeEntity({ name: "Mara" })],
      }),
    );
    panel.update(readyState());
    const card = panel.element.querySelector<HTMLElement>(
      '[data-testid="chat-context-tip"]',
    )!;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain("Mara no tiene ficha");
    expect(card.textContent).toContain("Crear ficha");

    card
      .querySelector<HTMLButtonElement>(
        '[data-testid="chat-context-tip-action"]',
      )!
      .click();
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    expect(input.value).toContain("Ayúdame a crear una ficha para Mara");
    expect(card.hidden).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("dismisses a contextual tip permanently through the callback", () => {
    const onDismissContextTip = vi.fn();
    const panel = new ChatPanel(
      options({
        onDismissContextTip,
        narrativeContext: [missingNarrativeEntity({ name: "Mara" })],
      }),
    );
    panel.update(readyState());
    const card = panel.element.querySelector<HTMLElement>(
      '[data-testid="chat-context-tip"]',
    )!;
    card
      .querySelector<HTMLButtonElement>(
        '[data-testid="chat-context-tip-dismiss"]',
      )!
      .click();
    expect(onDismissContextTip).toHaveBeenCalledWith(
      "missing-sheet:character:mara",
    );
    expect(card.hidden).toBe(true);
  });

  it("consumes the active tip when the user sends a message", () => {
    const onSend = vi.fn();
    const panel = new ChatPanel(
      options({
        onSend,
        narrativeContext: [missingNarrativeEntity({ name: "Mara" })],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    const card = panel.element.querySelector<HTMLElement>(
      '[data-testid="chat-context-tip"]',
    )!;
    input.value = "hola";
    input.dispatchEvent(new Event("input"));
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="chat-send"]')!
      .click();
    expect(onSend).toHaveBeenCalled();
    expect(card.hidden).toBe(true);

    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(card.hidden).toBe(true);
  });

  it("aggregates missing sheets and hides while the composer is busy", () => {
    const panel = new ChatPanel(
      options({
        narrativeContext: [
          missingNarrativeEntity({ name: "Mara" }),
          missingNarrativeEntity({ name: "Mateo" }),
          missingNarrativeEntity({ name: "Casa", kind: "location" }),
        ],
      }),
    );
    panel.update(readyState());
    const card = panel.element.querySelector<HTMLElement>(
      '[data-testid="chat-context-tip"]',
    )!;
    expect(card.textContent).toContain("3 entidades sin ficha");
    expect(card.textContent).toContain("Crear fichas");

    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "hola";
    input.dispatchEvent(new Event("input"));
    expect(card.hidden).toBe(true);
  });

  it("respects the setting, project dismissals and streaming", () => {
    const disabled = new ChatPanel(
      options({
        contextTipsEnabled: false,
        narrativeContext: [missingNarrativeEntity({ name: "Mara" })],
      }),
    );
    disabled.update(readyState());
    expect(
      disabled.element.querySelector<HTMLElement>(
        '[data-testid="chat-context-tip"]',
      )!.hidden,
    ).toBe(true);

    const dismissed = new ChatPanel(
      options({
        dismissedContextTips: ["missing-sheet:character:mara"],
        narrativeContext: [missingNarrativeEntity({ name: "Mara" })],
      }),
    );
    dismissed.update(readyState());
    expect(
      dismissed.element.querySelector<HTMLElement>(
        '[data-testid="chat-context-tip"]',
      )!.hidden,
    ).toBe(true);

    const streaming = new ChatPanel(
      options({ narrativeContext: [missingNarrativeEntity({ name: "Mara" })] }),
    );
    streaming.update({ ...readyState(), streaming: true });
    const card = streaming.element.querySelector<HTMLElement>(
      '[data-testid="chat-context-tip"]',
    )!;
    expect(card.hidden).toBe(true);
    streaming.update(readyState());
    expect(card.hidden).toBe(false);
  });

  it("blocks sending an inactive @skill mention", () => {
    const onSend = vi.fn();
    const panel = new ChatPanel(
      options({
        onSend,
        skills: [
          {
            id: "review",
            name: "Revisión de borrador",
            description: "",
            aliases: [],
            active: true,
          },
          {
            id: "release",
            name: "Release",
            description: "",
            aliases: [],
            active: false,
          },
        ],
      }),
    );
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    const send = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-send"]',
    )!;

    input.value = "Usa @release";
    input.dispatchEvent(new Event("input"));
    expect(send.disabled).toBe(true);
    expect(
      panel.element.querySelector('[data-testid="chat-skill-notice"]')
        ?.textContent,
    ).toContain("desactivada");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onSend).not.toHaveBeenCalled();

    input.value = "Usa @review";
    input.dispatchEvent(new Event("input"));
    expect(send.disabled).toBe(false);
    send.click();
    expect(onSend).toHaveBeenCalledWith("Usa @review", []);
  });

  it("shows attached skills in the user history", () => {
    const panel = new ChatPanel(
      options({
        skills: [
          {
            id: "review",
            name: "Revisión de borrador",
            description: "",
            aliases: [],
            active: true,
          },
        ],
      }),
    );
    const state = appendUserMessage(readyState(), "@review revisa esto", [
      { id: "review", name: "Review" },
    ]);
    panel.update(state);
    expect(panel.element.textContent).toContain("@review revisa esto");
    const chip = panel.element.querySelector(
      '[data-testid^="message-skill-"]',
    );
    expect(chip?.textContent).toContain("Revisión de borrador");
  });

  it("localizes skill permissions and renders loaded instructions", () => {
    const panel = new ChatPanel(options());
    panel.update({
      ...readyState(),
      permissions: [
        {
          id: "per_skill",
          action: "skill",
          resources: ["review"],
          save: [],
          message: "",
          toolId: "tool_skill",
          status: "pending",
        },
      ],
      messages: [
        {
          id: "assistant:msg_skill",
          role: "assistant",
          parts: [
            {
              type: "tool",
              tool: {
                id: "tool_skill",
                name: "skill",
                status: "completed",
                input: { name: "review" },
                output:
                  '<skill_content name="Review">\n# Review\nRead the draft.\n</skill_content>',
                error: "",
                executed: true,
                files: [],
                answers: [],
              },
            },
          ],
        },
      ],
    });

    expect(panel.element.textContent).toContain(
      "El agente quiere cargar una skill",
    );
    expect(panel.element.textContent).toContain("review");
    const card = panel.element.querySelector(".chat-tool-skill");
    expect(card).not.toBeNull();
    panel.element
      .querySelector<HTMLButtonElement>('[data-testid="tool-toggle-tool_skill"]')
      ?.click();
    expect(panel.element.textContent).toContain("Instrucciones cargadas");
    expect(panel.element.textContent).toContain("Read the draft.");
  });

  it("appends an editor selection to the current draft", () => {
    const panel = new ChatPanel(options());
    panel.update(readyState());
    const input = panel.element.querySelector<HTMLTextAreaElement>(
      '[data-testid="chat-input"]',
    )!;
    input.value = "Revisa esto";
    input.dispatchEvent(new Event("input"));
    panel.appendDraft("Contexto de `notas.md`:\n> Texto seleccionado");
    expect(input.value).toContain("Revisa esto");
    expect(input.value).toContain("Contexto de `notas.md`");
    expect(input.value).toContain("> Texto seleccionado");
  });

  it("moves answered questions into the history before the next message (T-3.10.10)", () => {
    const panel = new ChatPanel(options());
    const tool = {
      id: "tool_q",
      name: "question",
      status: "completed" as const,
      input: {
        questions: [
          {
            question: "¿Color favorito?",
            header: "Color",
            options: [{ label: "Rojo" }],
          },
        ],
      },
      output: "",
      error: "",
      executed: true,
      files: [],
      answers: [["Rojo"]],
    };
    const pendingForm = {
      id: "frm_1",
      title: "Questions",
      kind: "question",
      toolId: "tool_q",
      messageId: "msg_q",
      status: "pending" as const,
      answer: null,
      message: null,
      fields: [
        {
          key: "q0",
          title: "Color favorito",
          type: "string" as const,
          required: true,
          options: [{ value: "Rojo", label: "Rojo" }],
          custom: true,
        },
      ],
    };
    const questionState = {
      ...readyState(),
      streaming: true,
      messages: [
        {
          id: "assistant:msg_q",
          role: "assistant" as const,
          parts: [{ type: "tool" as const, tool }],
          streaming: true,
        },
      ],
      forms: [pendingForm],
    };
    panel.update(questionState);

    const footer = panel.element.querySelector<HTMLElement>(".chat-requests")!;
    expect(
      footer.querySelector('[data-testid="form-frm_1"]'),
    ).not.toBeNull();

    panel.update({
      ...questionState,
      forms: [
        {
          ...pendingForm,
          status: "answered",
          answer: { q0: "Rojo" },
        },
      ],
      messages: [
        questionState.messages[0],
        {
          id: "assistant:msg_next",
          role: "assistant" as const,
          parts: [
            {
              type: "text" as const,
              ordinal: 0,
              text: "Perfecto, sigo con el siguiente paso.",
            },
          ],
        },
      ],
    });

    const row = panel.element.querySelector<HTMLElement>(
      '[data-message-id="assistant:msg_q"]',
    )!;
    const children = [...row.children];
    const toolIndex = children.findIndex((child) =>
      child.classList.contains("chat-tool"),
    );
    const formIndex = children.findIndex(
      (child) => child.getAttribute("data-testid") === "form-frm_1",
    );
    expect(toolIndex).toBeGreaterThan(-1);
    expect(formIndex).toBe(toolIndex + 1);
    expect(footer.querySelector('[data-testid="form-frm_1"]')).toBeNull();
    expect(row.textContent).toContain("Respondida");
    expect(row.textContent).toContain("Rojo");

    const next = panel.element.querySelector<HTMLElement>(
      '[data-message-id="assistant:msg_next"]',
    )!;
    expect(
      row.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(next.textContent).toContain("Perfecto, sigo con el siguiente paso.");
  });

  it("updates streaming text in place without moving the chat when scrolled up (T-3.10.9)", () => {
    const panel = new ChatPanel(options());
    panel.update(streamingAssistant("Hola"));
    const messages = panel.element.querySelector<HTMLElement>(".chat-messages")!;
    const metrics = mockScrollMetrics(messages, {
      scrollHeight: 2000,
      clientHeight: 400,
      scrollTop: 200,
    });
    const row = messages.querySelector(
      '[data-message-id="assistant:msg_stream"]',
    )!;
    expect(row).not.toBeNull();

    panel.update(streamingAssistant("Hola, ¿en qué trabajamos?"));

    expect(
      messages.querySelector('[data-message-id="assistant:msg_stream"]'),
    ).toBe(row);
    expect(messages.textContent).toContain("Hola, ¿en qué trabajamos?");
    expect(metrics.scrollTop).toBe(200);
  });

  it("offers to resume following the work after scrolling up (T-3.14.1)", () => {
    const panel = new ChatPanel(options());
    panel.update(streamingAssistant("Hola"));
    const messages = panel.element.querySelector<HTMLElement>(".chat-messages")!;
    const metrics = mockScrollMetrics(messages, {
      scrollHeight: 2000,
      clientHeight: 400,
      scrollTop: 1600,
    });
    const button = panel.element.querySelector<HTMLButtonElement>(
      '[data-testid="chat-follow-work"]',
    )!;
    expect(button.hidden).toBe(true);

    metrics.scrollTop = 200;
    messages.dispatchEvent(new Event("scroll"));
    expect(button.hidden).toBe(false);

    button.click();
    expect(metrics.scrollTop).toBe(1600);
    expect(button.hidden).toBe(true);
  });

  it("restores the scroll position when the chat panel is reattached (T-3.14.1)", () => {
    const panel = new ChatPanel(options());
    document.body.appendChild(panel.element);
    panel.update(streamingAssistant("Hola"));
    const messages = panel.element.querySelector<HTMLElement>(".chat-messages")!;
    const metrics = mockScrollMetrics(messages, {
      scrollHeight: 2000,
      clientHeight: 400,
      scrollTop: 200,
    });

    const paused = panel.getScrollState();
    expect(paused).toEqual({ top: 200, following: false });
    metrics.scrollTop = 0;
    panel.restoreScrollState(paused);
    expect(metrics.scrollTop).toBe(200);

    metrics.scrollTop = 1600;
    const following = panel.getScrollState();
    expect(following).toEqual({ top: 2000, following: true });
    metrics.scrollTop = 0;
    panel.restoreScrollState(following);
    expect(metrics.scrollTop).toBe(1600);
    panel.element.remove();
  });

  it("keeps the chat pinned to the bottom while it was already there (T-3.10.9)", () => {
    const panel = new ChatPanel(options());
    panel.update(streamingAssistant("Hola"));
    const messages = panel.element.querySelector<HTMLElement>(".chat-messages")!;
    const metrics = mockScrollMetrics(
      messages,
      {
        scrollHeight: 2000,
        clientHeight: 400,
        scrollTop: 1600,
      },
      2200,
    );

    panel.update(streamingAssistant("Hola, ¿en qué trabajamos?"));

    expect(metrics.scrollTop).toBe(1800);
  });

  it("keeps pending questions alive while the answer streams (T-3.10.9)", () => {
    const form = {
      id: "frm_1",
      title: "Questions",
      kind: "question",
      toolId: null,
      messageId: null,
      status: "pending" as const,
      answer: null,
      message: null,
      fields: [
        {
          key: "q0",
          title: "Color favorito",
          type: "string" as const,
          required: true,
          options: [{ value: "Rojo", label: "Rojo" }],
          custom: true,
        },
      ],
    };
    const panel = new ChatPanel(options());
    panel.update({ ...streamingAssistant("Hola"), forms: [form] });
    const input = panel.element.querySelector<HTMLInputElement>(
      '[data-testid="form-input-frm_1-q0-custom"]',
    )!;
    expect(input).not.toBeNull();

    panel.update({
      ...streamingAssistant("Hola, ¿qué color prefieres?"),
      forms: [form],
    });

    expect(
      panel.element.querySelector(
        '[data-testid="form-input-frm_1-q0-custom"]',
      ),
    ).toBe(input);
  });
});
