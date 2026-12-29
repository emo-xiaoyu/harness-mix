// Connections settings page: a per-Host table of runtime components with an
// inspector pane (errors, installation help, model defaults) plus the
// Main/More agent grouping shared with the agent picker.

import type { HarnessMixError, HarnessInspection } from "@harnessmix/shared-contracts";

import {
  getSharedAgentGroupPreferenceStore,
  type AgentGroupPreferenceStore,
  type AgentGroupSection,
} from "../agent-group-preference.js";
import type { ExternalRendererAgent, RendererAgentAvailability } from "../agent-selection-state.js";
import {
  readNewThreadExternalConfigurationPreference,
  writeNewThreadExternalConfigurationPreference,
} from "../renderer-new-thread-preference.js";
import { createRendererAgentIcon, RENDERER_AGENT_LABELS } from "../renderer-agent-icon.js";
import type { RendererAdapterStatus } from "../versioned-renderer-adapter.js";
import type { RendererSettingsPageDefinition, RendererSettingsPageMountContext } from "./core.js";
import { createRendererSettingsIcon } from "./icons.js";
import type { RendererSettingsMessages } from "./localization.js";

export const HARNESSMIX_GITHUB_ISSUES_NEW_URL =
  "https://github.com/emo-xiaoyu/harness-mix/issues/new";

export const HARNESS_INSTALL_COMMANDS: Readonly<Partial<Record<ExternalRendererAgent, { command: string }>>> = Object.freeze({
  qoder: { command: "npm install -g @qoder-ai/qodercli" },
  codex: { command: "npm install -g @openai/codex" },
  pi: { command: "npm install -g @mariozechner/pi-coding-agent" },
  "claude-code": { command: "npm install -g @anthropic-ai/claude-code" },
  "deepseek-harness": { command: "npm install -g @deepseek-ai/dsh" },
  opencode: { command: "npm install -g opencode-ai" },
  grok: { command: "powershell -NoProfile -ExecutionPolicy Bypass -Command iex (irm https://x.ai/cli/install.ps1)" },
  omp: { command: "npm install -g @oh-my-pi/pi-coding-agent" },
  antigravity: { command: "powershell -NoProfile -ExecutionPolicy Bypass -Command iex (irm https://antigravity.google/cli/install.ps1)" },
  openclaw: { command: "npm install -g openclaw" },
  hermes: { command: "pip install hermes-agent" },
  cline: { command: "npm install -g cline" },
  "codex-harness": { command: "npm install -g @openai/codex" },
});

const HARNESS_INSTALL_URLS: Readonly<Record<ExternalRendererAgent, string>> = Object.freeze({
  pi: "https://pi.dev/",
  "claude-code": "https://code.claude.com/docs/en/quickstart",
  "deepseek-harness": "https://deepseek-harness.github.io/deepseek-harness/",
  opencode: "https://opencode.ai/docs/",
  grok: "https://grok.com/",
  omp: "https://github.com/can1357/oh-my-pi",
  antigravity: "https://antigravity.google/product/antigravity-cli",
  "kiro-cli": "https://kiro.dev/docs/cli/",
  openclaw: "https://docs.openclaw.ai/",
  hermes: "https://hermes-agent.nousresearch.com/",
  qoder: "https://qoder.com/",
  codebuddy: "https://www.codebuddy.ai/docs/cli/overview",
  zcode: "https://zcode.z.ai/",
  trae: "https://www.trae.ai/",
  'cursor-cli': "https://cursor.com/docs/cli/installation",
  cline: "https://docs.cline.bot/usage/cli-overview",
  "kimi-code": "https://moonshotai.github.io/kimi-code/",
  'codex-harness': 'https://developers.openai.com/codex/',
});

export interface RendererConnectionAgentSnapshot {
  readonly agent: ExternalRendererAgent;
  readonly availability: RendererAgentAvailability;
  readonly error: HarnessMixError | null;
  readonly webUiAvailable?: true;
}

export interface RendererConnectionHostSnapshot {
  readonly hostId: string;
  readonly active: boolean;
  readonly agents: readonly RendererConnectionAgentSnapshot[];
}

export interface RendererConnectionSnapshot {
  readonly adapter: RendererAdapterStatus;
  readonly hosts: readonly RendererConnectionHostSnapshot[];
}

export interface CustomAcpAgentConfig {
  readonly id: string;
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly description?: string;
  readonly installCommand?: string;
  readonly enabled?: boolean;
}

export interface CustomAcpListResult {
  readonly agents: readonly CustomAcpAgentConfig[];
  readonly presets: readonly CustomAcpAgentConfig[];
}

export interface CustomAcpProbeResult {
  readonly ok: boolean;
  readonly protocolVersion?: string | number | null;
  readonly serverInfo?: { readonly name?: string; readonly version?: string } | null;
  readonly error?: string;
  readonly durationMs?: number;
}

export interface RendererConnectionDiagnostics {
  snapshot(): RendererConnectionSnapshot;
  refresh(): Promise<void>;
  openWebUi?(hostId: string, agent: ExternalRendererAgent): Promise<void>;
  inspectHarness?(hostId: string, agent: ExternalRendererAgent): Promise<HarnessInspection>;
  installHarness?(hostId: string, agent: ExternalRendererAgent, options?: { terminal?: boolean }): Promise<{ success: boolean; command?: string; stdout?: string; stderr?: string; error?: string }>;
  listCustomAcpAgents?(): Promise<CustomAcpListResult>;
  probeCustomAcpAgent?(input: { command: string; args?: string[]; timeoutMs?: number }): Promise<CustomAcpProbeResult>;
  saveCustomAcpAgent?(input: { id: string; name: string; command: string; args: string[]; description?: string; installCommand?: string; enabled?: boolean }): Promise<{ agents: readonly CustomAcpAgentConfig[]; saved: CustomAcpAgentConfig }>;
  removeCustomAcpAgent?(input: { id: string }): Promise<{ agents: readonly CustomAcpAgentConfig[] }>;
  subscribe(listener: () => void): () => void;
}

type ConnectionAvailability = RendererAgentAvailability | RendererAdapterStatus["state"];
type ConnectionTone = "ready" | "checking" | "setup" | "failed";

interface ConnectionListItem {
  readonly key: string;
  readonly name: string;
  readonly availability: ConnectionAvailability;
  readonly error: HarnessMixError | null;
  readonly agentSnapshot?: RendererConnectionAgentSnapshot;
  readonly openWebUi?: () => Promise<void>;
}

function connectionStatusLabel(
  availability: ConnectionAvailability,
  messages: RendererSettingsMessages,
  hasError = false,
): string {
  // A component that exists but carries an error reports the error; one that
  // was never installed still reports "Not installed".
  if (hasError && availability !== "notInstalled") return messages.connectionStatusError;
  switch (availability) {
    case "ready":
      return messages.connectionStatusReady;
    case "checking":
      return messages.connectionStatusChecking;
    case "notInstalled":
      return messages.connectionStatusNotInstalled;
    case "unavailable":
      return messages.connectionStatusUnavailable;
    case "error":
      return messages.connectionStatusError;
    case "installing":
      return messages.connectionStatusInstalling;
    default:
      return messages.connectionStatusUnsupported;
  }
}

function connectionStatusTone(
  availability: ConnectionAvailability,
  hasError = false,
): ConnectionTone {
  if (hasError && availability !== "notInstalled") return "failed";
  if (availability === "ready") return "ready";
  if (availability === "checking" || availability === "installing") return "checking";
  if (availability === "notInstalled") return "setup";
  return "failed";
}

function buildDiagnosticsReport(
  hostId: string,
  item: Pick<ConnectionListItem, "name" | "availability" | "error">,
): string {
  const lines = [
    "harnessmix connection diagnostics",
    `host: ${hostId}`,
    `agent: ${item.name}`,
    `status: ${item.availability}`,
  ];
  const error = item.error;
  if (error) {
    lines.push(
      `error.code: ${error.code}`,
      `error.message: ${error.message}`,
      `retryable: ${error.retryable}`,
    );
    if (error.stage) lines.push(`stage: ${error.stage}`);
    if (error.durationMs !== undefined) lines.push(`durationMs: ${error.durationMs}`);
    if (error.diagnostic) lines.push(`diagnostic: ${error.diagnostic}`);
    if (error.stderrTail) lines.push(`stderr:\n${error.stderrTail}`);
  }
  return lines.join("\n");
}

function detailLine(document: Document, label: string, value: string): HTMLElement {
  const line = document.createElement("div");
  line.className = "settings-connection-detail-line";
  const name = document.createElement("span");
  name.textContent = label;
  const content = document.createElement("code");
  content.textContent = value;
  line.append(name, content);
  return line;
}

const COPY_FEEDBACK_RESTORE_MS = 2_000;

function setCopyButtonLabel(button: HTMLButtonElement, label: string): void {
  button.replaceChildren(createRendererSettingsIcon("copy", 16), label);
}

function flashCopyButtonFeedback(
  button: HTMLButtonElement,
  label: string,
  restoreLabel: string,
): void {
  setCopyButtonLabel(button, label);
  button.ownerDocument.defaultView?.setTimeout(() => {
    setCopyButtonLabel(button, restoreLabel);
  }, COPY_FEEDBACK_RESTORE_MS);
}

function copyDiagnosticsToClipboard(
  document: Document,
  button: HTMLButtonElement,
  report: string,
  messages: RendererSettingsMessages,
  restoreLabel: string,
): void {
  const clipboard = document.defaultView?.navigator.clipboard;
  if (!clipboard) {
    flashCopyButtonFeedback(button, messages.connectionCopyFailed, restoreLabel);
    return;
  }
  void clipboard.writeText(report).then(
    () => flashCopyButtonFeedback(button, messages.connectionCopied, restoreLabel),
    () => flashCopyButtonFeedback(button, messages.connectionCopyFailed, restoreLabel),
  );
}

// Host ids look like "<transport>:<percent-encoded name>"; "local" is special.
function connectionHostName(hostId: string, messages: RendererSettingsMessages): string {
  if (hostId === "local") return messages.connectionLocalHost;
  const separator = hostId.lastIndexOf(":");
  const encodedName = separator >= 0 ? hostId.slice(separator + 1) : hostId;
  try {
    return decodeURIComponent(encodedName);
  } catch {
    return encodedName;
  }
}

function createHostScrollButton(
  document: Document,
  direction: "left" | "right",
  messages: RendererSettingsMessages,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-connection-host-scroll";
  button.dataset.connectionHostScroll = direction;
  const label =
    direction === "left" ? messages.connectionHostsScrollLeft : messages.connectionHostsScrollRight;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(
    createRendererSettingsIcon(direction === "left" ? "chevron-left" : "chevron-right", 16),
  );
  return button;
}

function configureHostScroller(
  document: Document,
  strip: HTMLElement,
  tabs: HTMLElement,
  left: HTMLButtonElement,
  right: HTMLButtonElement,
): () => void {
  const maxScrollLeft = (): number =>
    Math.max(0, (tabs.scrollWidth || 0) - (tabs.clientWidth || 0));
  const updateButtons = (): void => {
    const maximum = maxScrollLeft();
    strip.dataset.connectionHostOverflow = String(maximum > 1);
    left.disabled = tabs.scrollLeft <= 1;
    right.disabled = maximum <= 1 || tabs.scrollLeft >= maximum - 1;
  };
  const scroll = (direction: -1 | 1): void => {
    const distance = Math.max(180, Math.round((tabs.clientWidth || 250) * 0.72));
    if (typeof tabs.scrollBy === "function") {
      tabs.scrollBy({ left: direction * distance, behavior: "smooth" });
    } else {
      tabs.scrollLeft += direction * distance;
      updateButtons();
    }
  };
  const onLeft = (): void => scroll(-1);
  const onRight = (): void => scroll(1);
  // Horizontal wheel anywhere over the tabs drives the same scroll, so the
  // strip stays usable without the arrow buttons.
  const onWheel = (event: WheelEvent): void => {
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const maximum = maxScrollLeft();
    const canScroll = delta < 0 ? tabs.scrollLeft > 1 : tabs.scrollLeft < maximum - 1;
    if (!delta || maximum <= 1 || !canScroll) return;
    event.preventDefault();
    tabs.scrollLeft += delta;
  };
  left.addEventListener("click", onLeft);
  right.addEventListener("click", onRight);
  tabs.addEventListener("scroll", updateButtons, { passive: true });
  tabs.addEventListener("wheel", onWheel, { passive: false });
  const ownerWindow = document.defaultView;
  ownerWindow?.addEventListener("resize", updateButtons);
  ownerWindow?.setTimeout(updateButtons, 0);
  updateButtons();
  return () => {
    left.removeEventListener("click", onLeft);
    right.removeEventListener("click", onRight);
    tabs.removeEventListener("scroll", updateButtons);
    tabs.removeEventListener("wheel", onWheel);
    ownerWindow?.removeEventListener("resize", updateButtons);
  };
}

function createConnectionIdentityIcon(
  document: Document,
  item: ConnectionListItem,
  size: number,
): HTMLElement {
  const container = document.createElement("span");
  container.className = item.agentSnapshot
    ? "settings-connection-row__mark settings-connection-row__mark--logo"
    : "settings-connection-row__mark";
  container.setAttribute("aria-hidden", "true");
  if (item.agentSnapshot) {
    container.append(createRendererAgentIcon(item.agentSnapshot.agent, size, document));
  } else {
    container.textContent = "CH";
  }
  return container;
}

interface ConnectionRowGroupController {
  readonly section: AgentGroupSection;
  readonly moveLabel: string;
  readonly dragHandleTitle: string;
  toggleSection(): void;
  onDragStart(event: DragEvent): void;
  onDragOver(event: DragEvent): void;
  onDragLeave(event: DragEvent): void;
  onDrop(event: DragEvent): void;
  onDragEnd(event: DragEvent): void;
}

function createConnectionRow(
  document: Document,
  item: ConnectionListItem,
  messages: RendererSettingsMessages,
  selected: boolean,
  select: () => void,
  group: ConnectionRowGroupController | null = null,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "settings-connection-row";
  row.dataset.connectionItem = item.key;
  row.dataset.connectionSelected = String(selected);
  row.tabIndex = selected ? 0 : -1;
  row.setAttribute("role", "row");

  const identity = document.createElement("div");
  identity.className = "settings-connection-row__identity";
  identity.setAttribute("role", "cell");
  if (group) {
    const handle = document.createElement("span");
    handle.className = "settings-connection-row__handle";
    handle.setAttribute("aria-hidden", "true");
    handle.title = group.dragHandleTitle;
    handle.append(createRendererSettingsIcon("grip-vertical", 15));
    identity.append(handle);
  }
  const label = document.createElement("strong");
  label.textContent = item.name;
  identity.append(createConnectionIdentityIcon(document, item, 19), label);

  const status = document.createElement("span");
  status.className = "settings-connection-row__status";
  status.dataset.connectionTone = connectionStatusTone(item.availability, item.error !== null);
  status.setAttribute("role", "cell");
  status.textContent = connectionStatusLabel(item.availability, messages, item.error !== null);

  const action = document.createElement("div");
  action.className = "settings-connection-row__action";
  action.setAttribute("role", "cell");
  if (item.agentSnapshot?.availability === "notInstalled") {
    const install = document.createElement("a");
    install.className = "settings-connection-install-link";
    install.href = HARNESS_INSTALL_URLS[item.agentSnapshot.agent];
    install.target = "_blank";
    install.rel = "noopener noreferrer";
    install.setAttribute("aria-label", `${messages.connectionOpenInstallation}: ${item.name}`);
    install.title = messages.connectionOpenInstallation;
    install.append(createRendererSettingsIcon("download", 17));
    action.append(install);
  } else if (item.error) {
    const viewError = document.createElement("button");
    viewError.type = "button";
    viewError.className = "settings-connection-view-error";
    viewError.textContent = messages.connectionViewError;
    viewError.addEventListener("click", (event) => {
      event.stopPropagation();
      select();
    });
    action.append(viewError);
  }
  if (group) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "settings-connection-row__group-toggle";
    toggle.title = group.moveLabel;
    toggle.setAttribute("aria-label", group.moveLabel);
    toggle.append(
      createRendererSettingsIcon(group.section === "main" ? "chevron-down" : "chevron-up", 15),
    );
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      group.toggleSection();
    });
    action.append(toggle);
  }

  row.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (target?.closest?.("a")) return;
    select();
  });
  row.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    select();
  });
  if (group) {
    row.draggable = true;
    row.dataset.connectionGroupSection = group.section;
    row.addEventListener("dragstart", group.onDragStart);
    row.addEventListener("dragover", group.onDragOver);
    row.addEventListener("dragleave", group.onDragLeave);
    row.addEventListener("drop", group.onDrop);
    row.addEventListener("dragend", group.onDragEnd);
  }
  row.append(identity, status, action);
  return row;
}

function createInspectorHeader(
  document: Document,
  item: ConnectionListItem,
  messages: RendererSettingsMessages,
): HTMLElement {
  const header = document.createElement("header");
  header.className = "settings-connection-inspector__header";
  const identity = document.createElement("div");
  identity.className = "settings-connection-inspector__identity";
  const title = document.createElement("strong");
  title.textContent = item.name;
  identity.append(createConnectionIdentityIcon(document, item, 20), title);
  const status = document.createElement("span");
  status.className = "settings-connection-row__status";
  status.dataset.connectionTone = connectionStatusTone(item.availability, item.error !== null);
  status.textContent = connectionStatusLabel(item.availability, messages, item.error !== null);
  header.append(identity, status);
  return header;
}

function renderOneClickInstallSection(
  document: Document,
  container: HTMLElement,
  agent: ExternalRendererAgent,
  name: string,
  hostId: string,
  messages: RendererSettingsMessages,
  diagnostics: RendererConnectionDiagnostics | null,
): void {
  const section = document.createElement("div");
  section.className = "settings-connection-install-callout";

  const head = document.createElement("div");
  head.className = "settings-connection-install-head";
  const icon = document.createElement("span");
  icon.className = "settings-connection-install-callout__icon";
  icon.append(createRendererSettingsIcon("download", 18));
  const copy = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = `${messages.connectionInstall} ${name}`;
  const description = document.createElement("p");
  description.textContent = messages.connectionInstallDescription;
  copy.append(title, description);
  head.append(icon, copy);

  const commandInfo = HARNESS_INSTALL_COMMANDS[agent];

  const actions = document.createElement("div");
  actions.className = "settings-install-actions";

  const feedback = document.createElement("div");
  feedback.className = "settings-install-feedback";

  const downloadLink = document.createElement("a");
  downloadLink.href = HARNESS_INSTALL_URLS[agent];
  downloadLink.target = "_blank";
  downloadLink.rel = "noopener noreferrer";
  downloadLink.append(createRendererSettingsIcon("external-link", 15), messages.officialDownload);

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "settings-command-button settings-command-button--secondary";
  refreshBtn.append(createRendererSettingsIcon("diagnose", 15), messages.refreshDetection);
  refreshBtn.addEventListener("click", () => {
    void diagnostics?.refresh();
  });

  // No CLI package exists for standalone tools (Kiro, Cursor, CodeBuddy,
  // Trae, ZCode, ...) — guide the user through a manual install instead.
  if (!commandInfo) {
    const manualCard = document.createElement("div");
    manualCard.className = "settings-install-manual-card";
    const manualBadge = document.createElement("div");
    manualBadge.className = "settings-install-manual-badge";
    manualBadge.textContent = messages.manualInstallTitle;
    const manualNotice = document.createElement("p");
    manualNotice.className = "settings-install-manual-notice";
    manualNotice.textContent = messages.manualInstallNotice;

    const stepsList = document.createElement("ol");
    stepsList.className = "settings-install-steps";
    for (const stepText of [messages.manualInstallStep1, messages.manualInstallStep2, messages.manualInstallStep3]) {
      const stepItem = document.createElement("li");
      stepItem.textContent = stepText;
      stepsList.append(stepItem);
    }
    manualCard.append(manualBadge, manualNotice, stepsList);

    downloadLink.className = "settings-command-button";
    actions.append(downloadLink, refreshBtn);
    section.append(head, manualCard, actions, feedback);
    container.append(section);
    return;
  }

  // A real install command exists: show it with one-click / terminal / copy.
  const commandBox = document.createElement("div");
  commandBox.className = "settings-install-command-box";
  const commandLabel = document.createElement("span");
  commandLabel.className = "settings-install-command-label";
  commandLabel.textContent = messages.installCommandLabel;
  const commandRow = document.createElement("div");
  commandRow.className = "settings-install-command-row";
  const code = document.createElement("code");
  code.textContent = commandInfo.command;
  commandRow.append(code);
  commandBox.append(commandLabel, commandRow);

  downloadLink.className = "settings-command-button settings-command-button--secondary";

  const installBtn = document.createElement("button");
  installBtn.type = "button";
  installBtn.className = "settings-command-button";
  installBtn.append(createRendererSettingsIcon("download", 15), messages.oneClickInstall);

  const terminalBtn = document.createElement("button");
  terminalBtn.type = "button";
  terminalBtn.className = "settings-command-button settings-command-button--secondary";
  terminalBtn.append(createRendererSettingsIcon("external-link", 15), messages.installInTerminal);
  terminalBtn.title = messages.installInTerminal;

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "settings-command-button settings-command-button--secondary";
  copyBtn.append(createRendererSettingsIcon("copy", 15), messages.copyInstallCommand);

  copyBtn.addEventListener("click", () => {
    const clipboard = document.defaultView?.navigator?.clipboard;
    if (clipboard) {
      void clipboard.writeText(commandInfo.command).then(() => {
        copyBtn.replaceChildren(createRendererSettingsIcon("check", 15), messages.installCommandCopied);
        document.defaultView?.setTimeout(() => {
          copyBtn.replaceChildren(createRendererSettingsIcon("copy", 15), messages.copyInstallCommand);
        }, 2000);
      });
    }
  });

  terminalBtn.addEventListener("click", () => {
    feedback.className = "settings-install-feedback settings-feedback-success";
    feedback.textContent = messages.terminalInstalling;
    if (diagnostics?.installHarness) {
      void diagnostics.installHarness(hostId, agent, { terminal: true });
    }
  });

  const restoreInstallButton = (): void => {
    installBtn.disabled = false;
    installBtn.replaceChildren(createRendererSettingsIcon("download", 15), messages.oneClickInstall);
  };

  installBtn.addEventListener("click", () => {
    if (installBtn.disabled) return;
    installBtn.disabled = true;
    installBtn.replaceChildren(createRendererSettingsIcon("download", 15), messages.oneClickInstalling);
    feedback.textContent = "";
    feedback.className = "settings-install-feedback";

    const run = async () => {
      if (!diagnostics?.installHarness) {
        // No installer bridge: fall back to copying the command for the user.
        const text = commandInfo.command;
        await document.defaultView?.navigator?.clipboard?.writeText(text);
        feedback.className = "settings-install-feedback settings-feedback-warning";
        feedback.textContent = messages.oneClickInstallFailed;
        restoreInstallButton();
        return;
      }
      try {
        const result = await diagnostics.installHarness(hostId, agent);
        if (result.success) {
          feedback.className = "settings-install-feedback settings-feedback-success";
          feedback.textContent = messages.oneClickInstallSuccess;
          installBtn.replaceChildren(createRendererSettingsIcon("check", 15), messages.oneClickInstallSuccess);
          document.defaultView?.setTimeout(() => {
            void diagnostics.refresh();
          }, 1000);
        } else {
          feedback.className = "settings-install-feedback settings-feedback-error";
          feedback.textContent = `${messages.oneClickInstallFailed} ${result.error ?? ""}`;
          restoreInstallButton();
        }
      } catch (err: unknown) {
        feedback.className = "settings-install-feedback settings-feedback-error";
        feedback.textContent = `${messages.oneClickInstallFailed} ${err instanceof Error ? err.message : String(err)}`;
        restoreInstallButton();
      }
    };
    void run();
  });

  actions.append(installBtn, terminalBtn, copyBtn, downloadLink, refreshBtn);
  section.append(head, commandBox, actions, feedback);
  container.append(section);
}

function renderModelConfigurationSection(
  document: Document,
  container: HTMLElement,
  agent: ExternalRendererAgent,
  hostId: string,
  messages: RendererSettingsMessages,
  diagnostics: RendererConnectionDiagnostics | null,
): void {
  const card = document.createElement("div");
  card.className = "settings-model-config-panel";

  const cardHead = document.createElement("div");
  cardHead.className = "settings-model-config-head";
  const title = document.createElement("strong");
  title.className = "settings-model-config-title";
  title.textContent = messages.modelConfigurationTitle;
  const description = document.createElement("p");
  description.className = "settings-model-config-description";
  description.textContent = messages.modelConfigurationDescription;
  cardHead.append(title, description);
  card.append(cardHead);

  const loading = document.createElement("div");
  loading.className = "settings-model-config-loading";
  loading.textContent = messages.loadingModels;
  card.append(loading);
  container.append(card);

  if (!diagnostics?.inspectHarness) {
    loading.textContent = messages.notAvailable;
    return;
  }

  void diagnostics.inspectHarness(hostId, agent).then(
    (inspection) => {
      loading.remove();
      if (inspection.status !== "ready") {
        const empty = document.createElement("div");
        empty.className = "settings-model-config-empty";
        empty.textContent = inspection.error?.message ?? messages.noModelsAvailable;
        card.append(empty);
        return;
      }
      const catalog = inspection.catalog;
      if (!catalog || !catalog.models || catalog.models.length === 0) {
        const empty = document.createElement("div");
        empty.className = "settings-model-config-empty";
        empty.textContent = messages.noModelsAvailable;
        card.append(empty);
        return;
      }

      const pref = readNewThreadExternalConfigurationPreference(
        agent,
        catalog,
        inspection.permissionModes,
      );

      const form = document.createElement("div");
      form.className = "settings-model-config-form";

      const modelField = document.createElement("div");
      modelField.className = "settings-model-config-field";
      const modelLabel = document.createElement("label");
      modelLabel.className = "settings-model-config-label";
      modelLabel.textContent = messages.modelSelectLabel;
      const modelSelect = document.createElement("select");
      modelSelect.className = "settings-model-config-select";

      const initialModelId = pref?.model.id ?? catalog.defaultModel?.id ?? catalog.models[0]?.ref.id;
      for (const m of catalog.models) {
        const option = document.createElement("option");
        option.value = m.ref.id;
        option.textContent = m.label || m.ref.id;
        if (m.ref.id === initialModelId) option.selected = true;
        modelSelect.append(option);
      }
      modelField.append(modelLabel, modelSelect);
      form.append(modelField);

      // Reasoning effort only appears when the selected model supports it.
      const thinkingField = document.createElement("div");
      thinkingField.className = "settings-model-config-field";
      const thinkingLabel = document.createElement("label");
      thinkingLabel.className = "settings-model-config-label";
      thinkingLabel.textContent = messages.thinkingSelectLabel;
      const thinkingSelect = document.createElement("select");
      thinkingSelect.className = "settings-model-config-select";
      thinkingField.append(thinkingLabel, thinkingSelect);

      const updateThinkingOptions = () => {
        const currentModel = catalog.models.find((m) => m.ref.id === modelSelect.value);
        const supportedIds = currentModel?.supportedThinkingOptionIds ?? catalog.thinkingOptions?.map((o) => o.id) ?? [];
        thinkingSelect.replaceChildren();

        const defaultOption = document.createElement("option");
        defaultOption.value = "";
        defaultOption.textContent = messages.thinkingOptionDefault;
        thinkingSelect.append(defaultOption);

        const availableThinking = (catalog.thinkingOptions ?? []).filter((o) => supportedIds.includes(o.id));
        if (availableThinking.length === 0) {
          thinkingField.style.display = "none";
          return;
        }
        thinkingField.style.display = "flex";
        for (const opt of availableThinking) {
          const option = document.createElement("option");
          option.value = opt.id;
          option.textContent = opt.label || opt.id;
          if (opt.id === (pref?.thinkingOptionId ?? catalog.defaultThinkingOptionId)) {
            option.selected = true;
          }
          thinkingSelect.append(option);
        }
      };

      updateThinkingOptions();
      modelSelect.addEventListener("change", updateThinkingOptions);
      form.append(thinkingField);

      const actions = document.createElement("div");
      actions.className = "settings-model-config-actions";

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "settings-command-button";
      saveBtn.append(createRendererSettingsIcon("check", 15), messages.saveModelPreference);

      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "settings-command-button settings-command-button--secondary";
      resetBtn.append(createRendererSettingsIcon("undo", 15), messages.resetModelPreference);

      const feedback = document.createElement("span");
      feedback.className = "settings-model-config-feedback";

      saveBtn.addEventListener("click", () => {
        const targetModel = catalog.models.find((m) => m.ref.id === modelSelect.value);
        if (!targetModel) return;
        const thinkingOpt = catalog.thinkingOptions?.find((o) => o.id === thinkingSelect.value);
        const thinkingVal = thinkingOpt?.id;
        writeNewThreadExternalConfigurationPreference(agent, targetModel.ref, thinkingVal);
        feedback.className = "settings-model-config-feedback settings-feedback-success";
        feedback.textContent = messages.preferenceSaved;
        document.defaultView?.setTimeout(() => {
          feedback.textContent = "";
        }, 3500);
      });

      resetBtn.addEventListener("click", () => {
        const defaultRef = catalog.defaultModel ?? catalog.models[0]?.ref;
        if (!defaultRef) return;
        writeNewThreadExternalConfigurationPreference(agent, defaultRef, catalog.defaultThinkingOptionId);
        modelSelect.value = defaultRef.id;
        updateThinkingOptions();
        if (catalog.defaultThinkingOptionId) thinkingSelect.value = catalog.defaultThinkingOptionId;
        feedback.className = "settings-model-config-feedback settings-feedback-info";
        feedback.textContent = messages.preferenceReset;
        document.defaultView?.setTimeout(() => {
          feedback.textContent = "";
        }, 3500);
      });

      actions.append(saveBtn, resetBtn, feedback);
      form.append(actions);
      card.append(form);
    },
    (err: unknown) => {
      loading.textContent = `${messages.connectionErrorTitle}: ${err instanceof Error ? err.message : String(err)}`;
    },
  );
}

function renderConnectionInspector(
  document: Document,
  inspector: HTMLElement,
  item: ConnectionListItem,
  hostId: string,
  messages: RendererSettingsMessages,
  diagnostics: RendererConnectionDiagnostics | null = null,
): void {
  inspector.replaceChildren(createInspectorHeader(document, item, messages));
  const body = document.createElement("div");
  body.className = "settings-connection-inspector__body";

  if (item.agentSnapshot && (item.agentSnapshot.availability === "notInstalled" || item.agentSnapshot.availability === "unavailable")) {
    renderOneClickInstallSection(
      document,
      body,
      item.agentSnapshot.agent,
      item.name,
      hostId,
      messages,
      diagnostics,
    );
  } else if (item.error) {
    const summary = document.createElement("div");
    summary.className = "settings-connection-error-summary";
    const title = document.createElement("strong");
    title.textContent = messages.connectionErrorTitle;
    const description = document.createElement("p");
    description.textContent = item.error.message;
    summary.append(title, description);

    const metadata = document.createElement("div");
    metadata.className = "settings-connection-error-metadata";
    metadata.append(
      detailLine(document, messages.connectionErrorCode, item.error.code),
      detailLine(document, messages.connectionRetryable, String(item.error.retryable)),
    );
    if (item.error.stage) {
      metadata.append(detailLine(document, messages.connectionFailureStage, item.error.stage));
    }
    if (item.error.durationMs !== undefined) {
      metadata.append(
        detailLine(document, messages.connectionDuration, `${item.error.durationMs} ms`),
      );
    }
    if (item.error.diagnostic) {
      metadata.append(detailLine(document, messages.connectionDiagnostic, item.error.diagnostic));
    }

    const logHeader = document.createElement("div");
    logHeader.className = "settings-connection-error-log-header";
    const logTitle = document.createElement("strong");
    logTitle.textContent = messages.connectionErrorLog;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "settings-command-button settings-command-button--secondary";
    setCopyButtonLabel(copy, messages.connectionCopyDetails);
    const report = buildDiagnosticsReport(hostId, item);
    copy.addEventListener("click", () => {
      copyDiagnosticsToClipboard(document, copy, report, messages, messages.connectionCopyDetails);
    });
    logHeader.append(logTitle, copy);
    const log = document.createElement("pre");
    log.className = "settings-connection-stderr";
    log.textContent = item.error.stderrTail ?? item.error.diagnostic ?? report;

    const actions = document.createElement("div");
    actions.className = "settings-connection-error-actions";
    const issue = document.createElement("a");
    issue.className = "settings-command-button settings-command-button--secondary";
    issue.href = HARNESSMIX_GITHUB_ISSUES_NEW_URL;
    issue.target = "_blank";
    issue.rel = "noopener noreferrer";
    issue.append(messages.connectionOpenIssue, createRendererSettingsIcon("external-link", 14));
    actions.append(issue);
    const issueNote = document.createElement("p");
    issueNote.className = "settings-connection-issue-note";
    issueNote.textContent = messages.connectionIssueDescription;
    body.append(summary, metadata, logHeader, log, actions, issueNote);
  } else {
    const status = document.createElement("div");
    status.className = "settings-connection-state-summary";
    const title = document.createElement("strong");
    title.textContent = connectionStatusLabel(item.availability, messages);
    const description = document.createElement("p");
    description.textContent =
      item.availability === "ready"
        ? messages.connectionReadyDescription
        : messages.connectionUnavailableDescription;
    status.append(title, description);
    body.append(status);

    if (item.openWebUi) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "settings-command-button settings-command-button--secondary";
      open.dataset.connectionAction = "open-web-ui";
      open.append(
        messages.connectionOpenHarnessWeb,
        createRendererSettingsIcon("external-link", 14),
      );
      open.addEventListener("click", () => {
        if (open.disabled) return;
        open.disabled = true;
        void item
          .openWebUi?.()
          .catch(() => undefined)
          .finally(() => {
            open.disabled = false;
          });
      });
      body.append(open);
    }

    if (item.agentSnapshot && item.availability === "ready") {
      renderModelConfigurationSection(
        document,
        body,
        item.agentSnapshot.agent,
        hostId,
        messages,
        diagnostics,
      );
    }
  }

  inspector.append(body);
}

function connectionItems(
  snapshot: RendererConnectionSnapshot,
  host: RendererConnectionHostSnapshot,
  messages: RendererSettingsMessages,
  diagnostics: RendererConnectionDiagnostics | null,
): ConnectionListItem[] {
  return [
    {
      key: "renderer-adapter",
      name: messages.connectionAdapter,
      availability: snapshot.adapter.state,
      error: null,
    },
    ...host.agents.map((agent): ConnectionListItem => ({
      key: agent.agent,
      name: RENDERER_AGENT_LABELS[agent.agent],
      availability: agent.availability,
      error: agent.availability === "notInstalled" ? null : agent.error,
      agentSnapshot: agent,
      ...(host.hostId === "local" && agent.webUiAvailable && diagnostics?.openWebUi
        ? {
            openWebUi: () => diagnostics.openWebUi?.(host.hostId, agent.agent) ?? Promise.resolve(),
          }
        : {}),
    })),
  ];
}

// Another surface (today: the Agent picker's error indicator) can ask the
// Connections page to focus one Agent the next time it mounts. The request is
// consumed once; if the Agent lives under a different default Host tab it
// silently falls through to the regular "first needy item" fallback.
let pendingFocusAgent: string | null = null;

export function requestConnectionsPageFocus(agentKey: string): void {
  pendingFocusAgent = agentKey;
}

function createGroupDivider(
  document: Document,
  messages: RendererSettingsMessages,
  count: number,
): HTMLElement {
  const divider = document.createElement("div");
  divider.className = "settings-connection-group-divider";
  divider.setAttribute("role", "presentation");
  divider.textContent = `${messages.connectionGroupMoreLabel} (${count})`;
  return divider;
}

function createGroupMoreHint(document: Document, messages: RendererSettingsMessages): HTMLElement {
  const hint = document.createElement("div");
  hint.className = "settings-connection-group-hint";
  hint.setAttribute("role", "presentation");
  const title = document.createElement("strong");
  title.textContent = messages.connectionGroupMoreHintTitle;
  const body = document.createElement("span");
  body.textContent = messages.connectionGroupMoreHintBody;
  hint.append(title, body);
  return hint;
}

function createGroupResetButton(
  document: Document,
  messages: RendererSettingsMessages,
  onReset: () => void,
): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-connection-group-reset";
  button.append(createRendererSettingsIcon("undo", 14), messages.connectionGroupReset);
  button.addEventListener("click", onReset);
  return button;
}

function createCustomAcpPanel(
  document: Document,
  messages: RendererSettingsMessages,
  diagnostics: RendererConnectionDiagnostics,
): HTMLElement {
  const zh = messages.locale === "zh-CN";
  const panel = document.createElement("section");
  panel.className = "settings-custom-acp";
  panel.dataset.customAcpPanel = "true";

  const head = document.createElement("div");
  head.className = "settings-custom-acp__head";
  const title = document.createElement("h3");
  title.className = "settings-custom-acp__title";
  title.textContent = zh ? "声明式 ACP 引擎接入" : "Declarative ACP Agent Registry";
  const badge = document.createElement("span");
  badge.className = "settings-custom-acp__badge";
  badge.textContent = "ACP-First";
  head.append(title, badge);

  const desc = document.createElement("p");
  desc.className = "settings-custom-acp__desc";
  desc.textContent = zh
    ? "通过标准 ACP（Agent Client Protocol）声明任意外部 CLI 编码代理，无需编写适配器代码；内置一键握手探测与预设。"
    : "Register any external ACP-compatible coding CLI declaratively without custom adapter code, with live handshake probing.";

  const presetsBar = document.createElement("div");
  presetsBar.className = "settings-custom-acp__presets";
  const listEl = document.createElement("div");
  listEl.className = "settings-custom-acp__list";

  const form = document.createElement("div");
  form.className = "settings-custom-acp__form";
  const makeInput = (placeholder: string, key: string): HTMLInputElement => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "settings-custom-acp__input";
    input.placeholder = placeholder;
    input.dataset.customAcpField = key;
    return input;
  };
  const idInput = makeInput(zh ? "引擎 ID（如 my-acp）" : "Agent ID (e.g. my-acp)", "id");
  const nameInput = makeInput(zh ? "显示名称" : "Display Name", "name");
  const cmdInput = makeInput(zh ? "启动命令（如 opencode）" : "Command (e.g. opencode)", "command");
  const argsInput = makeInput(zh ? "参数（空格分隔，如 acp）" : "Args (space-separated, e.g. acp)", "args");
  form.append(idInput, nameInput, cmdInput, argsInput);

  const actions = document.createElement("div");
  actions.className = "settings-custom-acp__actions";
  const probeBtn = document.createElement("button");
  probeBtn.type = "button";
  probeBtn.className = "settings-command-button settings-command-button--secondary";
  probeBtn.textContent = zh ? "探测 ACP 握手" : "Probe ACP Handshake";
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "settings-command-button";
  saveBtn.textContent = zh ? "保存并注册" : "Save & Register";
  const statusEl = document.createElement("span");
  statusEl.className = "settings-custom-acp__status";
  actions.append(probeBtn, saveBtn, statusEl);

  const setStatus = (text: string, tone: "info" | "ok" | "error" = "info"): void => {
    statusEl.textContent = text;
    statusEl.dataset.tone = tone;
  };

  const renderAgents = (agents: readonly CustomAcpAgentConfig[]): void => {
    listEl.replaceChildren();
    if (!agents.length) {
      const empty = document.createElement("span");
      empty.className = "settings-custom-acp__desc";
      empty.textContent = zh ? "暂未添加自定义 ACP 引擎，可点击上方预设快速填入。" : "No custom ACP agents yet. Pick a preset above or enter a CLI command.";
      listEl.append(empty);
      return;
    }
    for (const agent of agents) {
      const row = document.createElement("div");
      row.className = "settings-custom-acp__row";
      const meta = document.createElement("div");
      meta.className = "settings-custom-acp__row-meta";
      const strong = document.createElement("strong");
      strong.textContent = `${agent.name} (${agent.id})`;
      const code = document.createElement("code");
      code.textContent = `${agent.command} ${(agent.args || []).join(" ")}`.trim();
      meta.append(strong, code);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "settings-command-button settings-command-button--secondary";
      removeBtn.textContent = zh ? "移除" : "Remove";
      removeBtn.addEventListener("click", () => {
        if (!diagnostics.removeCustomAcpAgent) return;
        removeBtn.disabled = true;
        void diagnostics.removeCustomAcpAgent({ id: agent.id }).then(
          (res) => {
            renderAgents(res.agents ?? []);
            setStatus(zh ? `已移除 ${agent.name}` : `Removed ${agent.name}`, "ok");
          },
          (err) => {
            removeBtn.disabled = false;
            setStatus(err instanceof Error ? err.message : String(err), "error");
          },
        );
      });
      row.append(meta, removeBtn);
      listEl.append(row);
    }
  };

  const parseArgs = (raw: string): string[] => raw.trim().split(/\s+/).filter(Boolean);

  probeBtn.addEventListener("click", () => {
    if (!diagnostics.probeCustomAcpAgent) return;
    const command = cmdInput.value.trim();
    if (!command) {
      setStatus(zh ? "请先填写启动命令" : "Enter a command first", "error");
      return;
    }
    probeBtn.disabled = true;
    setStatus(zh ? "正在执行 ACP initialize 握手…" : "Probing ACP handshake…");
    void diagnostics.probeCustomAcpAgent({ command, args: parseArgs(argsInput.value) }).then(
      (res) => {
        probeBtn.disabled = false;
        if (res.ok) {
          const server = res.serverInfo?.name ? ` · ${res.serverInfo.name}` : "";
          setStatus(zh ? `ACP 握手成功${server}（${res.durationMs ?? 0}ms）` : `ACP handshake OK${server} (${res.durationMs ?? 0}ms)`, "ok");
        } else {
          setStatus(res.error || (zh ? "ACP 握手失败" : "ACP probe failed"), "error");
        }
      },
      (err) => {
        probeBtn.disabled = false;
        setStatus(err instanceof Error ? err.message : String(err), "error");
      },
    );
  });

  saveBtn.addEventListener("click", () => {
    if (!diagnostics.saveCustomAcpAgent) return;
    const id = idInput.value.trim();
    const name = nameInput.value.trim();
    const command = cmdInput.value.trim();
    if (!id || !name || !command) {
      setStatus(zh ? "请填写引擎 ID、名称与命令" : "ID, Name and Command are required", "error");
      return;
    }
    saveBtn.disabled = true;
    void diagnostics.saveCustomAcpAgent({ id, name, command, args: parseArgs(argsInput.value), enabled: true }).then(
      (res) => {
        saveBtn.disabled = false;
        renderAgents(res.agents ?? []);
        setStatus(zh ? `已注册 ${name}` : `Registered ${name}`, "ok");
      },
      (err) => {
        saveBtn.disabled = false;
        setStatus(err instanceof Error ? err.message : String(err), "error");
      },
    );
  });

  panel.append(head, desc, presetsBar, listEl, form, actions);

  void diagnostics.listCustomAcpAgents?.().then(
    (res) => {
      presetsBar.replaceChildren();
      for (const preset of res.presets ?? []) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "settings-custom-acp__preset";
        pill.textContent = `+ ${preset.name}`;
        pill.addEventListener("click", () => {
          idInput.value = preset.id;
          nameInput.value = preset.name;
          cmdInput.value = preset.command;
          argsInput.value = (preset.args || []).join(" ");
          setStatus(zh ? `已填入预设：${preset.name}` : `Filled preset: ${preset.name}`);
        });
        presetsBar.append(pill);
      }
      renderAgents(res.agents ?? []);
    },
    (err) => setStatus(err instanceof Error ? err.message : String(err), "error"),
  );

  return panel;
}

export function createConnectionsSettingsPage(
  messages: RendererSettingsMessages,
  getDiagnostics: () => RendererConnectionDiagnostics | null,
  groupPreference: AgentGroupPreferenceStore = getSharedAgentGroupPreferenceStore(),
): RendererSettingsPageDefinition {
  return Object.freeze({
    id: "connections",
    label: messages.pageLabels.connections,
    icon: "connections",
    mount(context: RendererSettingsPageMountContext) {
      const document = context.content.ownerDocument;
      const header = document.createElement("div");
      header.className = "settings-connection-page-header";
      const headingCopy = document.createElement("div");
      const heading = document.createElement("div");
      heading.className = "settings-section-label";
      heading.textContent = messages.pageLabels.connections;
      const description = document.createElement("p");
      description.className = "settings-page-description";
      description.textContent = messages.connectionsDescription;
      headingCopy.append(heading, description);
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "settings-command-button settings-command-button--secondary";
      refresh.dataset.connectionAction = "refresh";
      refresh.append(createRendererSettingsIcon("diagnose", 16), messages.connectionRefresh);
      header.append(headingCopy, refresh);
      const content = document.createElement("div");
      content.className = "settings-connections-content";
      context.content.append(header, content);

      let pending = false;
      let selectedHostId: string | null = null;
      let selectedItemKey: string | null = null;
      let latestSnapshot: RendererConnectionSnapshot | null = null;
      let disposeHostScroller = (): void => undefined;

      const diagnostics = getDiagnostics();

      const setRefreshBusy = (busy: boolean): void => {
        refresh.disabled = busy;
        refresh.replaceChildren(
          createRendererSettingsIcon("diagnose", 16),
          busy ? messages.connectionRefreshing : messages.connectionRefresh,
        );
      };

      const runRefresh = (): void => {
        if (pending || !diagnostics) return;
        pending = true;
        setRefreshBusy(true);
        void context.runLatest(() => diagnostics.refresh(), {
          success() {
            pending = false;
            setRefreshBusy(false);
            render(diagnostics.snapshot());
          },
          failure(error) {
            pending = false;
            setRefreshBusy(false);
            // A diagnostics crash still has to surface somewhere: repaint
            // every agent as errored so the failure is inspectable.
            const snapshot = diagnostics.snapshot();
            render({
              ...snapshot,
              hosts: snapshot.hosts.map((host) => ({
                ...host,
                agents: host.agents.map((agent) => ({
                  ...agent,
                  availability: "error",
                  error: {
                    code: "internalError",
                    message: error instanceof Error ? error.message : String(error),
                    retryable: true,
                    stage: "request",
                  },
                })),
              })),
            });
          },
        });
      };

      const render = (snapshot: RendererConnectionSnapshot | null): void => {
        latestSnapshot = snapshot;
        disposeHostScroller();
        disposeHostScroller = () => undefined;
        content.replaceChildren();
        if (!snapshot) {
          const empty = document.createElement("div");
          empty.className = "settings-empty";
          empty.textContent = messages.connectionNoRuntime;
          content.append(empty);
          return;
        }
        const selectedHost =
          (selectedHostId
            ? snapshot.hosts.find((host) => host.hostId === selectedHostId)
            : undefined) ??
          snapshot.hosts.find((host) => host.active) ??
          snapshot.hosts.find((host) => host.hostId === "local") ??
          snapshot.hosts[0];
        if (!selectedHost) return;
        selectedHostId = selectedHost.hostId;

        const layout = document.createElement("div");
        layout.className = "settings-connections-layout";
        const list = document.createElement("section");
        list.className = "settings-connection-list";
        const hostStrip = document.createElement("div");
        hostStrip.className = "settings-connection-host-strip";
        const scrollLeft = createHostScrollButton(document, "left", messages);
        const tabs = document.createElement("div");
        tabs.className = "settings-connection-host-tabs";
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", messages.connectionHosts);
        const scrollRight = createHostScrollButton(document, "right", messages);
        const panelId = "harnessmix-settings-connection-host-panel";

        snapshot.hosts.forEach((host, index) => {
          const tab = document.createElement("button");
          tab.type = "button";
          tab.className = "settings-connection-host-tab";
          tab.dataset.connectionHostTab = host.hostId;
          tab.dataset.connectionHostActive = String(host.active);
          tab.setAttribute("role", "tab");
          tab.setAttribute("aria-controls", panelId);
          tab.setAttribute("aria-selected", String(host.hostId === selectedHost.hostId));
          tab.tabIndex = host.hostId === selectedHost.hostId ? 0 : -1;
          const hostName = connectionHostName(host.hostId, messages);
          tab.textContent = hostName;
          tab.title = host.active ? `${hostName} · ${messages.connectionActiveHost}` : hostName;
          tab.addEventListener("click", () => {
            selectedHostId = host.hostId;
            render(latestSnapshot);
          });
          // Roving arrow-key focus across the Host tabs.
          tab.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            const next =
              snapshot.hosts[(index + direction + snapshot.hosts.length) % snapshot.hosts.length];
            if (!next) return;
            selectedHostId = next.hostId;
            render(latestSnapshot);
            const nextTab = [
              ...content.querySelectorAll<HTMLButtonElement>("[data-connection-host-tab]"),
            ].find((candidate) => candidate.dataset.connectionHostTab === next.hostId);
            nextTab?.focus();
          });
          tabs.append(tab);
        });
        hostStrip.append(scrollLeft, tabs, scrollRight);

        const tableHeader = document.createElement("div");
        tableHeader.className = "settings-connection-table-header";
        tableHeader.setAttribute("role", "row");
        const componentHeading = document.createElement("span");
        componentHeading.textContent = messages.connectionComponent;
        componentHeading.setAttribute("role", "columnheader");
        const statusHeading = document.createElement("span");
        statusHeading.textContent = messages.connectionStatus;
        statusHeading.setAttribute("role", "columnheader");
        const actionHeading = document.createElement("span");
        actionHeading.setAttribute("aria-hidden", "true");
        tableHeader.append(componentHeading, statusHeading, actionHeading);

        const rows = document.createElement("div");
        rows.className = "settings-connection-rows";
        rows.id = panelId;
        rows.dataset.connectionHost = selectedHost.hostId;
        rows.setAttribute("role", "rowgroup");
        const inspector = document.createElement("aside");
        inspector.className = "settings-connection-inspector";
        inspector.setAttribute("aria-live", "polite");
        const items = connectionItems(snapshot, selectedHost, messages, diagnostics);
        if (!items.some((item) => item.key === selectedItemKey)) {
          const requestedFocus = pendingFocusAgent;
          pendingFocusAgent = null;
          selectedItemKey =
            (requestedFocus && items.some((item) => item.key === requestedFocus)
              ? requestedFocus
              : undefined) ??
            items.find(
              (item) => item.agentSnapshot?.availability === "notInstalled" || item.error !== null,
            )?.key ??
            items[0]?.key ??
            null;
        }
        const rowElements = new Map<string, HTMLElement>();
        const selectItem = (item: ConnectionListItem): void => {
          selectedItemKey = item.key;
          for (const [key, row] of rowElements) {
            const selected = key === item.key;
            row.dataset.connectionSelected = String(selected);
            row.tabIndex = selected ? 0 : -1;
          }
          renderConnectionInspector(document, inspector, item, selectedHost.hostId, messages, diagnostics);
        };

        // The Renderer adapter row stays pinned above the groupable Agents.
        const pinnedItem = items.find((item) => item.key === "renderer-adapter");
        if (pinnedItem) {
          const row = createConnectionRow(
            document,
            pinnedItem,
            messages,
            pinnedItem.key === selectedItemKey,
            () => selectItem(pinnedItem),
          );
          rowElements.set(pinnedItem.key, row);
          rows.append(row);
        }

        // Only real, switchable external Agents join the Main/More grouping.
        const groupableItems = items.filter(
          (item): item is ConnectionListItem & { agentSnapshot: RendererConnectionAgentSnapshot } =>
            item.agentSnapshot !== undefined,
        );
        const agentByKey = new Map(groupableItems.map((item) => [item.key, item]));
        const preferenceOrder = groupPreference
          .list()
          .filter((entry) => agentByKey.has(entry.agent));
        for (const item of groupableItems) {
          if (!preferenceOrder.some((entry) => entry.agent === item.key)) {
            preferenceOrder.push({ agent: item.key as ExternalRendererAgent, section: "main" });
          }
        }
        const mainEntries = preferenceOrder.filter((entry) => entry.section === "main");
        const moreEntries = preferenceOrder.filter((entry) => entry.section === "more");
        const nextInSection = (
          section: AgentGroupSection,
          agent: ExternalRendererAgent,
        ): ExternalRendererAgent | null => {
          const list = section === "main" ? mainEntries : moreEntries;
          const index = list.findIndex((entry) => entry.agent === agent);
          return index >= 0 ? (list[index + 1]?.agent ?? null) : null;
        };

        let draggingAgent: ExternalRendererAgent | null = null;
        // Only created when there is at least one groupable Agent; every read
        // is guarded by a null check.
        let moreZone: HTMLElement | null = null;
        const clearDropIndicators = (): void => {
          for (const row of rowElements.values()) row.dataset.connectionDropIndicator = "";
          if (moreZone) moreZone.dataset.connectionDragOver = "false";
        };
        const dropTargetSection = (
          agent: ExternalRendererAgent,
          event: DragEvent,
        ): { before: boolean; beforeAgent: ExternalRendererAgent | null } => {
          const row = rowElements.get(agent);
          const rect =
            row && typeof row.getBoundingClientRect === "function"
              ? row.getBoundingClientRect()
              : null;
          const before = rect ? event.clientY - rect.top < rect.height / 2 : true;
          const section = (row?.dataset.connectionGroupSection ?? "main") as AgentGroupSection;
          return { before, beforeAgent: before ? agent : nextInSection(section, agent) };
        };
        const createGroupController = (
          agent: ExternalRendererAgent,
          section: AgentGroupSection,
        ): ConnectionRowGroupController => ({
          section,
          moveLabel:
            section === "main"
              ? messages.connectionGroupMoveToMore
              : messages.connectionGroupMoveToMain,
          dragHandleTitle: messages.connectionGroupDragHandle,
          toggleSection() {
            groupPreference.moveAgent(agent, section === "main" ? "more" : "main", null);
          },
          onDragStart(event) {
            draggingAgent = agent;
            event.dataTransfer?.setData("text/plain", agent);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
            const row = rowElements.get(agent);
            if (row) row.dataset.connectionDragging = "true";
          },
          onDragOver(event) {
            if (!draggingAgent || draggingAgent === agent) return;
            event.preventDefault();
            const row = rowElements.get(agent);
            if (!row) return;
            const { before } = dropTargetSection(agent, event);
            clearDropIndicators();
            row.dataset.connectionDropIndicator = before ? "before" : "after";
          },
          onDragLeave() {
            const row = rowElements.get(agent);
            if (row) row.dataset.connectionDropIndicator = "";
          },
          onDrop(event) {
            event.preventDefault();
            if (!draggingAgent) return;
            const { beforeAgent } = dropTargetSection(agent, event);
            groupPreference.moveAgent(draggingAgent, section, beforeAgent);
            draggingAgent = null;
            clearDropIndicators();
          },
          onDragEnd() {
            draggingAgent = null;
            const row = rowElements.get(agent);
            if (row) row.dataset.connectionDragging = "false";
            clearDropIndicators();
          },
        });

        const appendGroupRow = (agent: ExternalRendererAgent, section: AgentGroupSection): void => {
          const item = agentByKey.get(agent);
          if (!item) return;
          const row = createConnectionRow(
            document,
            item,
            messages,
            item.key === selectedItemKey,
            () => selectItem(item),
            createGroupController(agent, section),
          );
          rowElements.set(item.key, row);
          rows.append(row);
        };

        for (const entry of mainEntries) appendGroupRow(entry.agent, "main");

        if (groupableItems.length > 0) {
          rows.append(createGroupDivider(document, messages, moreEntries.length));
          const zone = document.createElement("div");
          moreZone = zone;
          zone.className = "settings-connection-group-more";
          zone.setAttribute("role", "presentation");
          zone.addEventListener("dragover", (event) => {
            if (!draggingAgent) return;
            event.preventDefault();
            zone.dataset.connectionDragOver = "true";
          });
          zone.addEventListener("dragleave", () => {
            zone.dataset.connectionDragOver = "false";
          });
          zone.addEventListener("drop", (event) => {
            event.preventDefault();
            zone.dataset.connectionDragOver = "false";
            if (!draggingAgent) return;
            groupPreference.moveAgent(draggingAgent, "more", null);
            draggingAgent = null;
            clearDropIndicators();
          });
          if (moreEntries.length === 0) {
            zone.append(createGroupMoreHint(document, messages));
          } else {
            for (const entry of moreEntries) {
              const item = agentByKey.get(entry.agent);
              if (!item) continue;
              const row = createConnectionRow(
                document,
                item,
                messages,
                item.key === selectedItemKey,
                () => selectItem(item),
                createGroupController(entry.agent, "more"),
              );
              rowElements.set(item.key, row);
              zone.append(row);
            }
          }
          rows.append(zone);

          rows.append(
            createGroupResetButton(document, messages, () => {
              groupPreference.resetToDefault();
            }),
          );
        }

        const selectedItem = items.find((item) => item.key === selectedItemKey) ?? items[0];
        if (selectedItem) selectItem(selectedItem);
        list.append(hostStrip, tableHeader, rows);
        layout.append(list, inspector);
        content.append(layout);
        if (diagnostics?.listCustomAcpAgents && selectedHost.hostId === "local") {
          content.append(createCustomAcpPanel(document, messages, diagnostics));
        }
        disposeHostScroller = configureHostScroller(
          document,
          hostStrip,
          tabs,
          scrollLeft,
          scrollRight,
        );
        const selectedTab = [...tabs.children].find(
          (child) => child.getAttribute("aria-selected") === "true",
        ) as HTMLElement | undefined;
        selectedTab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      };

      render(diagnostics?.snapshot() ?? null);
      // Keep the Main/More grouping in sync with other surfaces (e.g. the
      // Agent picker's "Manage" shortcut).
      const unsubscribeGroup = groupPreference.subscribe(() =>
        render(diagnostics?.snapshot() ?? latestSnapshot),
      );
      if (!diagnostics) {
        refresh.disabled = true;
        return () => {
          disposeHostScroller();
          unsubscribeGroup();
        };
      }
      refresh.addEventListener("click", runRefresh);
      const unsubscribe = diagnostics.subscribe(() => render(diagnostics.snapshot()));
      return () => {
        disposeHostScroller();
        unsubscribe();
        unsubscribeGroup();
      };
    },
  });
}
