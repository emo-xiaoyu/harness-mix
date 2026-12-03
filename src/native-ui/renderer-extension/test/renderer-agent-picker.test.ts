import { describe, expect, it } from "vitest";

import { isNativeModelControlCandidate } from "../src/renderer-composer-dom.js";
import {
  codexAccountDisplayName,
  codexAccountPresentationSignature,
} from "../src/renderer-codex-account-options.js";
import {
  rendererAgentMenuPlacement,
  rendererAgentPickerTooltip,
  rendererAgentPickerView,
} from "../src/renderer-agent-picker.js";

describe("Renderer Agent picker presentation", () => {
  it("normalizes viewport coordinates against the Codex window zoom", () => {
    expect(
      rendererAgentMenuPlacement(
        { right: 1_440, top: 1_312 },
        { width: 1_920, height: 1_440 },
        1.6,
      ),
    ).toEqual({ left: 676, bottom: 86 });
  });

  it("falls back to unscaled positioning when the Codex window zoom is unavailable", () => {
    expect(
      rendererAgentMenuPlacement(
        { right: 900, top: 820 },
        { width: 1_200, height: 900 },
        Number.NaN,
      ),
    ).toEqual({ left: 676, bottom: 86 });
  });

  it("splits Codex Account email names from their muted domains", () => {
    const account = {
      accountId: "reviewer",
      label: "Reviewer",
      email: "reviewer@example.com",
      codexHome: "/tmp/reviewer",
      active: true,
      isDefault: false,
    };
    expect(codexAccountDisplayName(account)).toEqual({
      local: "reviewer",
      domain: "example.com",
      full: "reviewer@example.com",
    });
    expect(codexAccountDisplayName({ ...account, email: undefined })).toEqual({
      local: "Reviewer",
      domain: null,
      full: "Reviewer",
    });
  });

  it("refreshes Account presentation when live email metadata arrives", () => {
    const account = {
      accountId: "reviewer",
      label: "Reviewer",
      codexHome: "/tmp/reviewer",
      active: true,
      isDefault: false,
    };
    expect(codexAccountPresentationSignature([account])).not.toBe(
      codexAccountPresentationSignature([{ ...account, email: "reviewer@example.com" }]),
    );
  });

  it("includes the active Codex Account in the locked hover detail", () => {
    expect(
      rendererAgentPickerTooltip(
        { agent: "codex", phase: "locked" },
        {
          accountId: "reviewer",
          label: "Reviewer",
          email: "reviewer@example.com",
          codexHome: "/tmp/reviewer",
          active: true,
          isDefault: false,
        },
      ),
    ).toBe("Agent: Codex（官方原生） · reviewer@example.com (locked)");
    expect(rendererAgentPickerTooltip({ agent: "claude-code", phase: "locked" }, undefined)).toBe(
      "Agent: Claude Code (locked)",
    );
  });

  it("keeps a Codex draft switchable while disabling unavailable external Agents", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "unsupported", false, [
        "codex",
        "pi",
        "claude-code",
        "grok",
      ]),
    ).toEqual({
      label: "Codex（官方原生）",
      triggerDisabled: false,
      nativeModelHidden: false,
      optionDisabled: { codex: false, pi: true, "claude-code": true, grok: true },
      downloadVisible: { pi: false, "claude-code": false, grok: false },
      errorVisible: { pi: false, "claude-code": false, grok: false },
    });
  });

  it("keeps the Provider picker enabled when Codex has multiple Accounts", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "ready", false, ["codex"], {}, 2),
    ).toMatchObject({
      label: "Codex（官方原生）",
      triggerDisabled: false,
      optionDisabled: { codex: false },
    });
  });

  it("turns a submitted external Agent picker into a Harness handoff picker", () => {
    expect(
      rendererAgentPickerView(
        { agent: "pi", phase: "locked" },
        "ready",
        false,
        ["codex", "pi", "claude-code"],
        { pi: "ready", "claude-code": "ready" },
      ),
    ).toEqual({
      label: "Pi",
      triggerDisabled: false,
      nativeModelHidden: true,
      optionDisabled: { codex: true, pi: true, "claude-code": false },
      downloadVisible: { pi: false, "claude-code": false },
      errorVisible: { pi: false, "claude-code": false },
    });
  });

  it("offers another ready external Harness while keeping official Codex unavailable", () => {
    expect(
      rendererAgentPickerView(
        { agent: "pi", phase: "locked" },
        "ready",
        false,
        ["codex", "pi", "claude-code", "grok"],
        { pi: "ready", "claude-code": "ready", grok: "unavailable" },
      ),
    ).toMatchObject({
      triggerDisabled: false,
      optionDisabled: { codex: true, pi: true, "claude-code": false, grok: true },
    });
  });

  it("keeps an official Codex conversation locked because HostRuntime does not own it", () => {
    expect(
      rendererAgentPickerView(
        { agent: "codex", phase: "locked" },
        "ready",
        false,
        ["codex", "pi"],
        { pi: "ready" },
      ),
    ).toMatchObject({ triggerDisabled: true, optionDisabled: { codex: true, pi: true } });
  });

  it("hides the native Model and disables all choices while switching", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "ready", true, ["codex", "pi"]),
    ).toMatchObject({
      triggerDisabled: true,
      nativeModelHidden: true,
      optionDisabled: { codex: true, pi: true },
      downloadVisible: { pi: false },
    });
  });

  it("disables an uninstalled external Agent and exposes its install action", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "ready", false, ["codex", "pi"], {
        pi: "notInstalled",
      }),
    ).toEqual({
      label: "Codex（官方原生）",
      triggerDisabled: false,
      nativeModelHidden: false,
      optionDisabled: { codex: false, pi: true },
      downloadVisible: { pi: true },
      errorVisible: { pi: false },
    });
  });

  it("surfaces a distinct error action (not the install action) once a Harness fails", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "ready", false, ["codex", "pi"], {
        pi: "error",
      }),
    ).toEqual({
      label: "Codex（官方原生）",
      triggerDisabled: false,
      nativeModelHidden: false,
      optionDisabled: { codex: false, pi: true },
      downloadVisible: { pi: false },
      errorVisible: { pi: true },
    });
  });

  it("does not treat a first-load check as a connection error", () => {
    expect(
      rendererAgentPickerView({ agent: "codex", phase: "draft" }, "ready", false, ["codex", "pi"], {
        pi: "checking",
      }),
    ).toMatchObject({
      optionDisabled: { codex: false, pi: true },
      downloadVisible: { pi: false },
      errorVisible: { pi: false },
    });
  });

  it("recognizes only the native React Model menu as the Model candidate", () => {
    const element = (
      ownAttributes: readonly string[],
      matches: boolean,
      modelProps: boolean,
      attributes: Readonly<Record<string, string>> = {},
    ) => {
      const candidate = {
        getAttribute: (name: string) => attributes[name] ?? null,
        hasAttribute: (name: string) => ownAttributes.includes(name) || name in attributes,
        matches: () => matches,
      } as unknown as Element;
      Object.defineProperty(candidate, "__reactFiber$test", {
        value: {
          memoizedProps: modelProps
            ? {
                onSelectModel: () => undefined,
                onSelectReasoningEffort: () => undefined,
                reasoningEffort: "medium",
                fallbackPowerSelection: {},
              }
            : {},
        },
      });
      return candidate;
    };

    expect(isNativeModelControlCandidate(element([], true, true))).toBe(true);
    expect(
      isNativeModelControlCandidate(
        element([], true, false, {
          "data-codex-intelligence-trigger": "true",
          "data-composer-navigation-target": "reasoning",
        }),
      ),
    ).toBe(true);
    expect(
      isNativeModelControlCandidate(
        element([], true, false, {
          "data-selected-reasoning-effort": "medium",
          "data-composer-navigation-target": "reasoning",
        }),
      ),
    ).toBe(true);
    expect(isNativeModelControlCandidate(element([], true, false))).toBe(false);
    expect(isNativeModelControlCandidate(element([], false, true))).toBe(false);
    expect(
      isNativeModelControlCandidate(element(["data-harnessmix-agent-control"], true, true)),
    ).toBe(false);
  });
});
