import type {
  RendererSettingsPageDefinition,
  RendererSettingsPageMountContext,
} from "./core.js";
import { createHarnessIconElement } from "./harness-icons.js";
import type { RendererSettingsMessages } from "./localization.js";
import type { HarnessInspection } from "@harnessmix/shared-contracts";

export interface RendererCollaborationPreferences {
  collaboration: boolean;
  agentTeam: boolean;
  /** 并发子任务上限（默认 6）；旧 Host 可能缺省，客户端按默认值兜底 */
  maxConcurrentSubtasks: number;
  /** 单个 lead 回合的子任务上限（默认 16） */
  maxSubtasksPerTurn: number;
}

/** 旧 Host 缺省数字字段时的兜底，须与 host 侧 DEFAULT_* 保持一致 */
const PREFERENCE_LIMIT_FALLBACKS: Readonly<{
  [K in "maxConcurrentSubtasks" | "maxSubtasksPerTurn"]: number;
}> = {
  maxConcurrentSubtasks: 6,
  maxSubtasksPerTurn: 16,
};

export interface RendererTeamTemplateMember {
  name: string;
  role: string;
  agent: string;
  model?: { id: string; name: string; provider?: string };
  thinking?: string;
}

export interface RendererTeamTemplate {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  builtin?: boolean;
  members: Array<RendererTeamTemplateMember & { available: boolean }>;
}

export interface RendererCollaborationClient {
  getCollaborationPreferences(): Promise<RendererCollaborationPreferences>;
  saveCollaborationPreferences(
    input: Partial<RendererCollaborationPreferences>,
  ): Promise<RendererCollaborationPreferences>;
  listTeamTemplates?: (() => Promise<unknown>) | undefined;
  saveTeamTemplate?:
    | ((input: {
        id?: string;
        name: string;
        description?: string;
        members: RendererTeamTemplateMember[];
      }) => Promise<unknown>)
    | undefined;
  deleteTeamTemplate?: ((id: string) => Promise<unknown>) | undefined;
  restoreTeamTemplates?: (() => Promise<unknown>) | undefined;
  listAgents?:
    | (() => Promise<Array<{ id: string; name: string; available: boolean; teamReady?: boolean }>>)
    | undefined;
  inspectAgent?: ((id: string) => Promise<HarnessInspection>) | undefined;
}

interface PreferenceToggleSpec {
  readonly key: "collaboration" | "agentTeam";
  readonly title: string;
  readonly description: string;
}

interface PreferenceNumberSpec {
  readonly key: "maxConcurrentSubtasks" | "maxSubtasksPerTurn";
  readonly title: string;
  readonly description: string;
  readonly min: number;
  readonly max: number;
}

interface MemberDraft {
  name: string;
  role: string;
  agent: string;
  model?: { id: string; name: string; provider?: string };
  thinking?: string;
}

interface TemplateDraft {
  id?: string;
  builtin?: boolean;
  name: string;
  description: string;
  members: MemberDraft[];
}

type TemplateFilter = "all" | "builtin" | "custom";

const MAX_TEMPLATE_MEMBERS = 6;

function nativeModelRef(ref: string, label: string): RendererTeamTemplateMember["model"] | null {
  try {
    const binary = atob(ref.replace(/-/g, "+").replace(/_/g, "/"));
    const decoded = new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    const value = JSON.parse(decoded) as { id?: unknown; provider?: unknown };
    if (typeof value.id !== "string" || !value.id) return null;
    return {
      id: value.id,
      name: label,
      ...(typeof value.provider === "string" ? { provider: value.provider } : {}),
    };
  } catch {
    return null;
  }
}

function draftFromTemplate(template: RendererTeamTemplate): TemplateDraft {
  return {
    id: template.id,
    ...(template.builtin ? { builtin: true } : {}),
    name: template.name,
    description: template.description,
    members: template.members.map((member) => ({
      name: member.name,
      role: member.role,
      agent: member.agent,
      ...(member.model ? { model: member.model } : {}),
      ...(member.thinking ? { thinking: member.thinking } : {}),
    })),
  };
}

function blankTemplateDraft(defaultAgent = ""): TemplateDraft {
  return { name: "", description: "", members: [{ name: "", role: "", agent: defaultAgent }] };
}

// Settings → Collaboration. Multi-Agent collaboration and Agent Team are two
// separate switches (both default on). Turning collaboration off also takes
// the team capability down with it — teams are built on the collaboration
// runtime — and the UI expresses that dependency by disabling the team
// toggle. The lower half is the Master-Detail team-template workbench.
export function createCollaborationSettingsPage(
  messages: RendererSettingsMessages,
  getClient: () => RendererCollaborationClient | null,
): RendererSettingsPageDefinition {
  const zh = messages.locale === "zh-CN";
  return Object.freeze({
    id: "collaboration",
    label: messages.pageLabels.collaboration,
    icon: "collaboration",
    mount(context: RendererSettingsPageMountContext) {
      const document = context.content.ownerDocument;

      const headerRow = document.createElement("div");
      headerRow.className = "settings-collab-header";
      const heading = document.createElement("div");
      heading.className = "settings-section-label";
      heading.textContent = messages.pageLabels.collaboration;

      const readinessBadge = document.createElement("span");
      readinessBadge.className = "settings-collab-readiness";
      readinessBadge.hidden = true;
      const readinessDot = document.createElement("span");
      readinessDot.className = "settings-collab-readiness-dot";
      const readinessText = document.createElement("span");
      readinessBadge.append(readinessDot, readinessText);
      headerRow.append(heading, readinessBadge);

      const panel = document.createElement("section");
      panel.className = "settings-about-panel settings-collab-controls";
      panel.setAttribute("aria-live", "polite");

      const specs: readonly PreferenceToggleSpec[] = [
        {
          key: "collaboration",
          title: zh ? "多 Agent 协作" : "Multi-Agent collaboration",
          description: zh
            ? "在输入框输入 # 选择协同 Harness，主任务可将子任务委派给它们并行执行。"
            : "Type # in the composer to pick collaborator Harnesses; the lead task can delegate subtasks to them.",
        },
        {
          key: "agentTeam",
          title: zh ? "Agent Team" : "Agent Team",
          description: zh
            ? "允许主任务创建持久的多成员团队：共享任务图、成员邮箱与 Team Workbench。依赖多 Agent 协作。"
            : "Let the lead create a persistent named team with a shared task graph, member mailboxes and the Team Workbench. Requires Multi-Agent collaboration.",
        },
      ];

      const numberSpecs: readonly PreferenceNumberSpec[] = [
        {
          key: "maxConcurrentSubtasks",
          title: zh ? "并发子任务上限" : "Concurrent subtask limit",
          description: zh ? "同时运行的委派子任务数量上限" : "Max delegated subtasks running at once",
          min: 1,
          max: 24,
        },
        {
          key: "maxSubtasksPerTurn",
          title: zh ? "单回合子任务上限" : "Subtasks per turn limit",
          description: zh ? "单个 lead 回合内可派发的子任务总数上限" : "Max subtasks delegated in one lead turn",
          min: 1,
          max: 128,
        },
      ];

      const inputs = new Map<PreferenceToggleSpec["key"], HTMLInputElement>();
      for (const spec of specs) {
        const row = document.createElement("label");
        row.className = "settings-collab-toggle";
        const text = document.createElement("span");
        const title = document.createElement("strong");
        title.textContent = spec.title;
        const description = document.createElement("small");
        description.textContent = spec.description;
        text.append(title, description);

        const switchWrap = document.createElement("span");
        switchWrap.className = "settings-collab-switch";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = true;
        input.disabled = true;
        input.setAttribute("aria-label", spec.title);
        const track = document.createElement("span");
        track.className = "settings-collab-switch-track";
        switchWrap.append(input, track);

        inputs.set(spec.key, input);
        row.append(text, switchWrap);
        panel.append(row);
      }

      const numbers = new Map<
        PreferenceNumberSpec["key"],
        { input: HTMLInputElement; dec: HTMLButtonElement; inc: HTMLButtonElement }
      >();
      for (const spec of numberSpecs) {
        const row = document.createElement("div");
        row.className = "settings-collab-toggle";
        row.style.cursor = "default";
        const text = document.createElement("span");
        const title = document.createElement("strong");
        title.textContent = spec.title;
        const description = document.createElement("small");
        description.textContent = `${spec.description}（${spec.min}-${spec.max}）`;
        text.append(title, description);

        const stepper = document.createElement("div");
        stepper.className = "settings-collab-stepper";
        const dec = document.createElement("button");
        dec.type = "button";
        dec.textContent = "−";
        dec.disabled = true;
        dec.setAttribute("aria-label", zh ? `减少${spec.title}` : `Decrease ${spec.title}`);

        const input = document.createElement("input");
        input.type = "number";
        input.min = String(spec.min);
        input.max = String(spec.max);
        input.step = "1";
        input.disabled = true;
        input.setAttribute("aria-label", spec.title);

        const inc = document.createElement("button");
        inc.type = "button";
        inc.textContent = "+";
        inc.disabled = true;
        inc.setAttribute("aria-label", zh ? `增加${spec.title}` : `Increase ${spec.title}`);

        stepper.append(dec, input, inc);
        numbers.set(spec.key, { input, dec, inc });
        row.append(text, stepper);
        panel.append(row);
      }

      const status = document.createElement("p");
      status.className = "settings-update-summary";
      panel.append(status);
      context.content.append(headerRow, panel);

      let current: RendererCollaborationPreferences = {
        collaboration: true,
        agentTeam: true,
        ...PREFERENCE_LIMIT_FALLBACKS,
      };
      const clampNumber = (spec: PreferenceNumberSpec, value: number): number =>
        Math.min(spec.max, Math.max(spec.min, Math.round(value)));

      const saving = new Set<PreferenceToggleSpec["key"] | PreferenceNumberSpec["key"]>();
      const syncInputs = () => {
        for (const [key, input] of inputs) {
          input.checked = current[key];
          input.disabled = saving.has(key);
        }
        const team = inputs.get("agentTeam");
        if (team) team.disabled = !current.collaboration || saving.has("agentTeam");
        for (const spec of numberSpecs) {
          const ctrl = numbers.get(spec.key)!;
          const isSaving = saving.has(spec.key);
          ctrl.input.value = String(current[spec.key]);
          ctrl.input.disabled = isSaving;
          ctrl.dec.disabled = isSaving || current[spec.key] <= spec.min;
          ctrl.inc.disabled = isSaving || current[spec.key] >= spec.max;
        }
      };

      const client = getClient();
      if (!client) {
        status.textContent = zh
          ? "当前 Host 不支持协作开关。"
          : "Collaboration preferences are unavailable on this Host.";
        return undefined;
      }

      for (const spec of specs) {
        const input = inputs.get(spec.key)!;
        input.addEventListener("change", () => {
          if (saving.has(spec.key)) return;
          saving.add(spec.key);
          syncInputs();
          const patch = { [spec.key]: input.checked };
          void context.runLatest(() => client.saveCollaborationPreferences(patch), {
            success(saved) {
              saving.delete(spec.key);
              current = { ...PREFERENCE_LIMIT_FALLBACKS, ...saved };
              syncInputs();
              status.textContent = "";
            },
            failure(error) {
              saving.delete(spec.key);
              syncInputs();
              status.textContent = error instanceof Error ? error.message : String(error);
            },
          });
        });
      }

      const commitNumber = (spec: PreferenceNumberSpec, rawValue: number) => {
        if (saving.has(spec.key)) return;
        const limit = Number.isFinite(rawValue) ? clampNumber(spec, rawValue) : current[spec.key];
        saving.add(spec.key);
        syncInputs();
        const patch = { [spec.key]: limit };
        void context.runLatest(() => client.saveCollaborationPreferences(patch), {
          success(saved) {
            saving.delete(spec.key);
            current = { ...PREFERENCE_LIMIT_FALLBACKS, ...saved };
            syncInputs();
            status.textContent = "";
          },
          failure(error) {
            saving.delete(spec.key);
            syncInputs();
            status.textContent = error instanceof Error ? error.message : String(error);
          },
        });
      };

      for (const spec of numberSpecs) {
        const ctrl = numbers.get(spec.key)!;
        ctrl.input.addEventListener("change", () => {
          commitNumber(spec, Number.parseFloat(ctrl.input.value));
        });
        ctrl.dec.addEventListener("click", () => {
          commitNumber(spec, current[spec.key] - 1);
        });
        ctrl.inc.addEventListener("click", () => {
          commitNumber(spec, current[spec.key] + 1);
        });
      }

      void context.runLatest(() => client.getCollaborationPreferences(), {
        success(value) {
          current = { ...PREFERENCE_LIMIT_FALLBACKS, ...value };
          syncInputs();
        },
        failure(error) {
          status.textContent = error instanceof Error ? error.message : String(error);
        },
      });

      attachTeamTemplates(context, client, zh, (readyCount, totalCount) => {
        readinessBadge.hidden = false;
        readinessBadge.dataset.state = readyCount > 0 ? "ok" : "warn";
        readinessText.textContent = zh
          ? `${readyCount}/${totalCount} 个协作 Harness 就绪`
          : `${readyCount}/${totalCount} Harnesses team-ready`;
      });
      return undefined;
    },
  });
}

function attachTeamTemplates(
  context: RendererSettingsPageMountContext,
  client: RendererCollaborationClient,
  zh: boolean,
  onReadiness: (readyCount: number, totalCount: number) => void,
): void {
  if (!client.listTeamTemplates || !client.saveTeamTemplate || !client.deleteTeamTemplate) return;
  const document = context.content.ownerDocument;

  const section = document.createElement("section");
  section.className = "settings-about-panel settings-collab-templates-panel";

  const head = document.createElement("div");
  head.className = "settings-collab-templates-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "settings-collab-templates-title";
  const title = document.createElement("strong");
  title.textContent = zh ? "团队模板" : "Team templates";
  const intro = document.createElement("p");
  intro.className = "settings-update-summary";
  intro.style.margin = "0";
  intro.textContent = zh
    ? "在输入框输入 # 并切换到「团队」页签即可按模板启动多 Agent 协作。成员以原生免询问权限运行。"
    : "Type # in the composer and select Team to launch a roster. Members run with native no-prompt permissions.";
  titleWrap.append(title, intro);

  const headActions = document.createElement("div");
  headActions.className = "settings-update-actions";
  const createBtn = document.createElement("button");
  createBtn.type = "button";
  createBtn.className = "settings-command-button";
  createBtn.textContent = zh ? "+ 新建模板" : "+ New template";
  const restoreBuiltins = document.createElement("button");
  restoreBuiltins.type = "button";
  restoreBuiltins.className = "settings-command-button settings-command-button--secondary";
  restoreBuiltins.textContent = zh ? "恢复内置模板" : "Restore built-ins";
  restoreBuiltins.title = zh
    ? "补回被删除的内置通用模板（你改造过的同名模板保持原样）"
    : "Re-add deleted built-in templates (customized ones are left untouched)";
  restoreBuiltins.hidden = !client.restoreTeamTemplates;
  headActions.append(createBtn, restoreBuiltins);
  head.append(titleWrap, headActions);

  const agentsNoticeRow = document.createElement("div");
  agentsNoticeRow.className = "settings-update-actions";
  agentsNoticeRow.hidden = true;
  const agentsNotice = document.createElement("span");
  agentsNotice.style.fontSize = "12px";
  agentsNotice.style.color = "var(--settings-danger, #ef6666)";
  const retryAgents = document.createElement("button");
  retryAgents.type = "button";
  retryAgents.className = "settings-command-button settings-command-button--secondary";
  retryAgents.textContent = zh ? "重试" : "Retry";
  agentsNoticeRow.append(agentsNotice, retryAgents);

  const error = document.createElement("p");
  error.setAttribute("role", "alert");
  error.hidden = true;
  error.style.color = "var(--settings-danger, #ef6666)";
  error.style.margin = "0";
  error.style.fontSize = "12px";

  const workbench = document.createElement("div");
  workbench.className = "settings-collab-workbench";

  // Left column: filter bar + template list
  const listCol = document.createElement("div");
  listCol.className = "settings-collab-list-col";
  const filterBar = document.createElement("div");
  filterBar.className = "settings-collab-filter-bar";
  const segmented = document.createElement("div");
  segmented.className = "settings-collab-segmented";
  const list = document.createElement("div");
  list.className = "settings-collab-template-list";
  filterBar.append(segmented);
  listCol.append(filterBar, list);

  // Right column: live detail editor pane
  const editor = document.createElement("div");
  editor.style.minWidth = "0";

  workbench.append(listCol, editor);
  section.append(head, agentsNoticeRow, error, workbench);
  context.content.append(section);

  let agents: Array<{ id: string; name: string; available: boolean; teamReady?: boolean }> = [];
  let agentsIssue: string | null = null;
  let templates: RendererTeamTemplate[] = [];
  let filter: TemplateFilter = "all";
  let draft: TemplateDraft | null = null;
  let busy = false;
  const inspections = new Map<string, HarnessInspection>();

  const showError = (message: string): void => {
    error.hidden = false;
    error.textContent = message;
  };
  const agentById = (id: string) => agents.find((agent) => agent.id === id);
  const agentDisplayName = (id: string): string => agentById(id)?.name ?? id;
  const defaultReadyAgentId = () =>
    agents.find((agent) => agent.available && agent.teamReady !== false)?.id ?? agents[0]?.id ?? "";

  const syncAgentsNotice = () => {
    agentsNoticeRow.hidden = !agentsIssue;
    if (agentsIssue) agentsNotice.textContent = agentsIssue;
  };

  const renderFilterBar = () => {
    segmented.replaceChildren();
    const specs: Array<[TemplateFilter, string]> = [
      ["all", zh ? `全部 (${templates.length})` : `All (${templates.length})`],
      [
        "builtin",
        zh
          ? `内置 (${templates.filter((t) => t.builtin).length})`
          : `Built-in (${templates.filter((t) => t.builtin).length})`,
      ],
      [
        "custom",
        zh
          ? `自定义 (${templates.filter((t) => !t.builtin).length})`
          : `Custom (${templates.filter((t) => !t.builtin).length})`,
      ],
    ];
    for (const [key, label] of specs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.setAttribute("aria-pressed", filter === key ? "true" : "false");
      btn.addEventListener("click", () => {
        filter = key;
        renderFilterBar();
        renderList();
      });
      segmented.append(btn);
    }
  };

  const loadAgents = () => {
    if (!client.listAgents) {
      agentsIssue = zh
        ? "当前 Host 未提供 Harness 目录，成员只能沿用已保存的 Harness。"
        : "This Host does not expose a Harness catalog; members keep stored Harness ids.";
      syncAgentsNotice();
      return;
    }
    agentsIssue = null;
    syncAgentsNotice();
    void client.listAgents!().then(
      (value) => {
        if (context.signal.aborted) return;
        agents = Array.isArray(value) ? value.filter((agent) => agent && typeof agent.id === "string") : [];
        const readyCount = agents.filter((a) => a.available && a.teamReady !== false).length;
        onReadiness(readyCount, agents.length);
        if (!agents.length) {
          agentsIssue = zh
            ? "没有可选的 Harness，请重试或检查 Harness 安装状态。"
            : "No selectable Harnesses. Retry or check Harness installation.";
        }
        syncAgentsNotice();
        renderList();
        if (draft) renderEditor();
      },
      (failure: unknown) => {
        if (context.signal.aborted) return;
        agents = [];
        agentsIssue = `${zh ? "Harness 目录加载失败：" : "Failed to load the Harness catalog: "}${failure instanceof Error ? failure.message : String(failure)}`;
        syncAgentsNotice();
      },
    );
  };

  const templateCard = (template: RendererTeamTemplate): HTMLElement => {
    const card = document.createElement("article");
    card.className = "settings-collab-template-card";
    card.dataset.selected = draft?.id === template.id ? "true" : "false";
    card.tabIndex = 0;

    const topRow = document.createElement("div");
    topRow.className = "settings-collab-card-top";
    const name = document.createElement("strong");
    name.className = "settings-collab-card-name";
    name.textContent = template.name;
    topRow.append(name);

    if (template.builtin) {
      const builtinBadge = document.createElement("span");
      builtinBadge.className = "settings-collab-badge";
      builtinBadge.textContent = zh ? "内置" : "Built-in";
      topRow.append(builtinBadge);
    }

    const usage = document.createElement("button");
    usage.type = "button";
    usage.className = "settings-collab-usage";
    const usageText = `# ${template.name}`;
    usage.textContent = usageText;
    usage.title = zh ? `点击复制「${usageText} 」` : `Click to copy "${usageText} "`;
    usage.addEventListener("click", (ev) => {
      ev.stopPropagation();
      void navigator.clipboard?.writeText(`${usageText} `).then(
        () => {
          usage.textContent = zh ? "已复制 ✓" : "Copied ✓";
          setTimeout(() => {
            usage.textContent = usageText;
          }, 1400);
        },
        () => {},
      );
    });
    topRow.append(usage);
    card.append(topRow);

    if (template.description) {
      const desc = document.createElement("div");
      desc.className = "settings-collab-card-desc";
      desc.textContent = template.description;
      card.append(desc);
    }

    const membersRow = document.createElement("div");
    membersRow.className = "settings-collab-template-members";
    const stack = document.createElement("div");
    stack.className = "settings-collab-avatar-stack";
    let hasWarning = false;
    for (const member of template.members) {
      const info = member.agent ? agentById(member.agent) : undefined;
      if (!member.agent || (info && (!info.available || info.teamReady === false))) {
        hasWarning = true;
      }
      const chip = document.createElement("span");
      chip.className = "settings-collab-avatar-chip";
      chip.append(
        createHarnessIconElement(document, member.agent || "default", agentDisplayName(member.agent || ""), 14),
        document.createTextNode(member.name || agentDisplayName(member.agent) || (zh ? "未命名" : "Unnamed")),
      );
      stack.append(chip);
    }
    membersRow.append(stack);
    if (hasWarning) {
      const warn = document.createElement("span");
      warn.className = "settings-collab-badge settings-collab-badge--warn";
      warn.textContent = zh ? "待配置" : "Needs setup";
      membersRow.append(warn);
    }
    card.append(membersRow);

    const selectCard = () => {
      draft = draftFromTemplate(template);
      renderList();
      renderEditor();
    };
    card.addEventListener("click", selectCard);
    card.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        selectCard();
      }
    });
    return card;
  };

  const renderList = () => {
    list.replaceChildren();
    const visible = templates.filter((t) =>
      filter === "builtin" ? Boolean(t.builtin) : filter === "custom" ? !t.builtin : true,
    );
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "settings-update-summary";
      empty.textContent = templates.length
        ? zh
          ? "当前筛选下暂无模板。"
          : "No templates match this filter."
        : zh
          ? "暂无模板，点击「+ 新建模板」定义第一套编成。"
          : "No templates yet. Create one to define your first roster.";
      list.append(empty);
      return;
    }
    for (const template of visible) {
      list.append(templateCard(template));
    }
  };

  const inspecting = new Set<string>();
  const inspectAgent = (agentId: string) => {
    if (!agentId || inspections.has(agentId) || inspecting.has(agentId) || !client.inspectAgent) return;
    inspecting.add(agentId);
    void client
      .inspectAgent(agentId)
      .then(
        (value) => {
          if (context.signal.aborted) return;
          inspections.set(agentId, value);
          if (draft) renderMembers();
        },
        (failure) => {
          if (!context.signal.aborted) {
            showError(failure instanceof Error ? failure.message : String(failure));
          }
        },
      )
      .finally(() => inspecting.delete(agentId));
  };

  let renderMembers: () => void = () => {};
  let renderTopology: () => void = () => {};

  const memberEditorRow = (member: MemberDraft, index: number): HTMLElement => {
    const row = document.createElement("div");
    row.className = "settings-collab-member-row";

    const top = document.createElement("div");
    top.className = "settings-collab-member-top";

    const badge = document.createElement("span");
    badge.className = "settings-collab-member-index";
    badge.title = member.agent ? agentDisplayName(member.agent) : zh ? "待指定 Harness" : "No harness selected";
    badge.replaceChildren(
      createHarnessIconElement(document, member.agent, agentDisplayName(member.agent), 16),
    );

    const select = document.createElement("select");
    select.className = "settings-collab-select";
    select.setAttribute("aria-label", `${member.name || (zh ? "成员" : "Member")} · Harness`);
    select.appendChild(new Option(zh ? "选择 Harness…" : "Harness…", "", true, !member.agent));
    for (const agent of agents) {
      select.appendChild(
        new Option(
          !agent.available
            ? `${agent.name} (${zh ? "不可用" : "unavailable"})`
            : agent.teamReady === false
              ? `${agent.name} (${zh ? "无免询问模式" : "no no-prompt mode"})`
              : agent.name,
          agent.id,
          false,
          member.agent === agent.id,
        ),
      );
      select.lastElementChild!.toggleAttribute("disabled", !agent.available || agent.teamReady === false);
    }
    if (member.agent && !agents.some((agent) => agent.id === member.agent)) {
      select.appendChild(new Option(member.agent, member.agent, true, true));
    }
    select.addEventListener("change", () => {
      draft!.members[index]!.agent = select.value;
      delete draft!.members[index]!.model;
      delete draft!.members[index]!.thinking;
      renderMembers();
      renderTopology();
    });

    const nameField = document.createElement("input");
    nameField.type = "text";
    nameField.className = "settings-collab-input";
    nameField.placeholder = zh ? "成员名称（如：审查员）" : "Member name";
    nameField.value = member.name;
    nameField.setAttribute("aria-label", zh ? "成员名称" : "Member name");
    nameField.addEventListener("input", () => {
      draft!.members[index]!.name = nameField.value;
      renderTopology();
    });

    const removeMember = document.createElement("button");
    removeMember.type = "button";
    removeMember.className = "settings-collab-member-remove";
    removeMember.textContent = "×";
    removeMember.title = zh ? "移除成员" : "Remove member";
    removeMember.disabled = draft!.members.length <= 1;
    removeMember.addEventListener("click", () => {
      draft!.members.splice(index, 1);
      renderMembers();
      renderTopology();
    });

    top.append(badge, select, nameField, removeMember);

    const roleGroup = document.createElement("label");
    roleGroup.className = "settings-collab-member-field";
    roleGroup.textContent = zh ? "角色职责" : "Role";
    const roleField = document.createElement("input");
    roleField.type = "text";
    roleField.className = "settings-collab-input";
    roleField.placeholder = zh ? "自定义职责描述（会进入团队指令）" : "Custom role instructions";
    roleField.value = member.role;
    roleField.setAttribute("aria-label", zh ? "角色职责" : "Role");
    roleField.addEventListener("input", () => {
      draft!.members[index]!.role = roleField.value;
    });
    roleGroup.append(roleField);

    const bottom = document.createElement("div");
    bottom.className = "settings-collab-member-bottom";

    const modelField = document.createElement("label");
    modelField.className = "settings-collab-member-field";
    modelField.textContent = zh ? "模型" : "Model";
    const modelSelect = document.createElement("select");
    modelSelect.className = "settings-collab-select";
    modelSelect.append(new Option(zh ? "使用原生默认模型" : "Native default model", ""));

    const inspection = inspections.get(member.agent);
    if (!inspection && member.agent) inspectAgent(member.agent);
    if (inspection?.status === "ready") {
      for (const entry of inspection.catalog.models) {
        const native = nativeModelRef(entry.ref.id, entry.label);
        if (!native) continue;
        const option = new Option(entry.label, entry.ref.id);
        if (native.id === member.model?.id && native.provider === member.model?.provider) {
          option.selected = true;
        }
        modelSelect.append(option);
      }
    }
    modelSelect.disabled = !inspection || inspection.status !== "ready";

    const thinkingField = document.createElement("div");
    thinkingField.className = "settings-collab-member-field";
    const thinkingLabel = document.createElement("span");
    thinkingLabel.textContent = zh ? "思考强度" : "Thinking";
    const thinkingControlHost = document.createElement("div");
    thinkingField.append(thinkingLabel, thinkingControlHost);

    const syncThinking = () => {
      thinkingControlHost.replaceChildren();
      const selectedModel =
        inspection?.status === "ready"
          ? inspection.catalog.models.find((entry) => entry.ref.id === modelSelect.value)
          : undefined;
      const supported =
        inspection?.status === "ready"
          ? selectedModel?.supportedThinkingOptionIds ??
            inspection.catalog.thinkingOptions.map((entry) => entry.id)
          : [];
      const availableOptions =
        inspection?.status === "ready"
          ? inspection.catalog.thinkingOptions.filter((entry) => supported.includes(entry.id))
          : [];

      if (!availableOptions.length) {
        const hint = document.createElement("span");
        hint.className = "settings-collab-badge";
        hint.textContent =
          inspection?.status === "ready"
            ? zh
              ? "原生模型未提供独立档位"
              : "No native levels"
            : zh
              ? "使用原生默认强度"
              : "Native default";
        thinkingControlHost.append(hint);
        return;
      }

      if (availableOptions.length <= 4) {
        const pillBar = document.createElement("div");
        pillBar.className = "settings-collab-thinking-pills";
        const allItems: Array<{ id: string; label: string }> = [
          { id: "", label: zh ? "默认" : "Default" },
          ...availableOptions.map((o) => ({ id: o.id, label: o.label })),
        ];
        for (const opt of allItems) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "settings-collab-thinking-pill";
          pill.textContent = opt.label;
          const active = (member.thinking ?? "") === opt.id;
          pill.setAttribute("aria-pressed", active ? "true" : "false");
          pill.addEventListener("click", () => {
            if (opt.id) draft!.members[index]!.thinking = opt.id;
            else delete draft!.members[index]!.thinking;
            syncThinking();
          });
          pillBar.append(pill);
        }
        thinkingControlHost.append(pillBar);
        return;
      }

      const thinkingSelect = document.createElement("select");
      thinkingSelect.className = "settings-collab-select";
      thinkingSelect.append(new Option(zh ? "使用原生默认强度" : "Native default", ""));
      for (const option of availableOptions) {
        thinkingSelect.append(
          new Option(option.label, option.id, false, option.id === member.thinking),
        );
      }
      thinkingSelect.addEventListener("change", () => {
        if (thinkingSelect.value) draft!.members[index]!.thinking = thinkingSelect.value;
        else delete draft!.members[index]!.thinking;
      });
      thinkingControlHost.append(thinkingSelect);
    };

    modelSelect.addEventListener("change", () => {
      const selected =
        inspection?.status === "ready"
          ? inspection.catalog.models.find((entry) => entry.ref.id === modelSelect.value)
          : null;
      const native = selected ? nativeModelRef(selected.ref.id, selected.label) : null;
      if (native) draft!.members[index]!.model = native;
      else delete draft!.members[index]!.model;
      delete draft!.members[index]!.thinking;
      syncThinking();
    });

    syncThinking();
    modelField.append(modelSelect);
    bottom.append(modelField, thinkingField);

    row.append(top, roleGroup, bottom);
    return row;
  };

  const renderEditor = () => {
    editor.replaceChildren();
    error.hidden = true;
    if (!draft) {
      const placeholder = document.createElement("div");
      placeholder.className = "settings-collab-editor-pane";
      const msg = document.createElement("p");
      msg.className = "settings-update-summary";
      msg.style.margin = "0";
      msg.textContent = zh
        ? "在左侧选择一个团队模板进行编辑，或点击「+ 新建模板」创建新编成。"
        : "Select a template on the left to edit, or click \"+ New template\" to create one.";
      placeholder.append(msg);
      editor.append(placeholder);
      return;
    }

    const pane = document.createElement("div");
    pane.className = "settings-collab-editor-pane";

    const editorHead = document.createElement("div");
    editorHead.className = "settings-collab-editor-head";
    const headTitle = document.createElement("strong");
    headTitle.textContent = draft.id
      ? zh
        ? `编辑模板 · ${draft.name || "未命名"}`
        : `Edit template · ${draft.name || "Untitled"}`
      : zh
        ? "新建团队模板"
        : "New team template";
    editorHead.append(headTitle);

    if (draft.id) {
      const deletingId = draft.id;
      const deletingName = draft.name;
      const deletingBuiltin = draft.builtin;
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "settings-command-button settings-command-button--secondary";
      deleteBtn.textContent = zh ? "删除模板" : "Delete";
      deleteBtn.addEventListener("click", () => {
        if (busy) return;
        const confirmText =
          deletingBuiltin && client.restoreTeamTemplates
            ? zh
              ? `删除内置模板「${deletingName}」？之后可通过「恢复内置模板」找回。`
              : `Delete built-in template "${deletingName}"? It can be restored later via "Restore built-ins".`
            : zh
              ? `删除团队模板「${deletingName}」？`
              : `Delete team template "${deletingName}"?`;
        if (!window.confirm(confirmText)) return;
        busy = true;
        void client.deleteTeamTemplate!(deletingId).then(
          () => {
            busy = false;
            if (context.signal.aborted) return;
            draft = null;
            void reload();
          },
          (failure: unknown) => {
            busy = false;
            if (!context.signal.aborted) {
              showError(failure instanceof Error ? failure.message : String(failure));
            }
          },
        );
      });
      editorHead.append(deleteBtn);
    }

    // Live Lead → Members mini topology preview bar
    const topology = document.createElement("div");
    topology.className = "settings-collab-topology";
    renderTopology = () => {
      topology.replaceChildren();
      const leadChip = document.createElement("span");
      leadChip.className = "settings-collab-topology-lead";
      leadChip.textContent = zh ? "Lead 主线程" : "Lead Thread";
      topology.append(leadChip, document.createTextNode("→"));
      for (const m of draft!.members) {
        const chip = document.createElement("span");
        chip.className = "settings-collab-avatar-chip";
        chip.append(
          createHarnessIconElement(document, m.agent || "default", agentDisplayName(m.agent || ""), 13),
          document.createTextNode(m.name || agentDisplayName(m.agent) || (zh ? "待配置" : "Pending")),
        );
        topology.append(chip);
      }
    };
    renderTopology();

    const formGrid = document.createElement("div");
    formGrid.className = "settings-collab-form-grid";

    const nameGroup = document.createElement("label");
    nameGroup.className = "settings-collab-input-group";
    nameGroup.textContent = zh ? "模板名称" : "Template name";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "settings-collab-input";
    nameInput.placeholder = zh ? "必填，1-80 字符" : "Required, 1-80 chars";
    nameInput.value = draft.name;
    nameInput.addEventListener("input", () => {
      draft!.name = nameInput.value;
      headTitle.textContent = draft!.id
        ? zh
          ? `编辑模板 · ${draft!.name || "未命名"}`
          : `Edit template · ${draft!.name || "Untitled"}`
        : zh
          ? "新建团队模板"
          : "New team template";
    });
    nameGroup.append(nameInput);

    const descGroup = document.createElement("label");
    descGroup.className = "settings-collab-input-group";
    descGroup.textContent = zh ? "描述 / 缺省团队目标（可选）" : "Description / default goal (optional)";
    const descriptionInput = document.createElement("input");
    descriptionInput.type = "text";
    descriptionInput.className = "settings-collab-input";
    descriptionInput.placeholder = zh ? "说明该团队的典型协作目标" : "Describe this team's typical goal";
    descriptionInput.value = draft.description;
    descriptionInput.addEventListener("input", () => {
      draft!.description = descriptionInput.value;
    });
    descGroup.append(descriptionInput);
    formGrid.append(nameGroup, descGroup);

    const membersBox = document.createElement("div");
    membersBox.className = "settings-collab-members-stack";

    const addMember = document.createElement("button");
    addMember.type = "button";
    addMember.className = "settings-collab-add-member";

    const syncAddMemberBtn = () => {
      const count = draft?.members.length ?? 0;
      addMember.disabled = count >= MAX_TEMPLATE_MEMBERS;
      addMember.textContent = zh
        ? `+ 添加成员（${count}/${MAX_TEMPLATE_MEMBERS}）`
        : `+ Add member (${count}/${MAX_TEMPLATE_MEMBERS})`;
    };

    renderMembers = () => {
      membersBox.replaceChildren();
      const currentDraft = draft!;
      currentDraft.members.forEach((member, index) => {
        membersBox.append(memberEditorRow(member, index));
      });
      syncAddMemberBtn();
    };
    renderMembers();

    addMember.addEventListener("click", () => {
      if (draft!.members.length >= MAX_TEMPLATE_MEMBERS) return;
      draft!.members.push({ name: "", role: "", agent: defaultReadyAgentId() });
      renderMembers();
      renderTopology();
    });

    const footer = document.createElement("div");
    footer.className = "settings-collab-editor-footer";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "settings-command-button settings-command-button--secondary";
    cancel.textContent = zh ? "取消" : "Cancel";
    cancel.addEventListener("click", () => {
      draft = null;
      renderList();
      renderEditor();
    });
    const save = document.createElement("button");
    save.type = "button";
    save.className = "settings-command-button";
    save.textContent = zh ? "保存模板" : "Save template";
    save.addEventListener("click", () => {
      if (busy || !draft) return;
      busy = true;
      const payload = {
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name,
        description: draft.description,
        members: draft.members.map((m) => ({
          name: m.name,
          role: m.role,
          agent: m.agent,
          ...(m.model ? { model: m.model } : {}),
          ...(m.thinking ? { thinking: m.thinking } : {}),
        })),
      };
      void client.saveTeamTemplate!(payload).then(
        () => {
          busy = false;
          if (context.signal.aborted) return;
          void reload(draft?.id);
        },
        (failure: unknown) => {
          busy = false;
          if (!context.signal.aborted) {
            showError(failure instanceof Error ? failure.message : String(failure));
          }
        },
      );
    });
    footer.append(cancel, save);

    pane.append(editorHead, topology, formGrid, membersBox, addMember, footer);
    editor.append(pane);
  };

  const reload = (preferredId?: string) => {
    error.hidden = true;
    void client.listTeamTemplates!().then(
      (value) => {
        if (context.signal.aborted) return;
        const payload = value as { templates?: RendererTeamTemplate[] };
        templates = Array.isArray(payload?.templates) ? payload.templates : [];
        if (preferredId) {
          const matched = templates.find((t) => t.id === preferredId);
          draft = matched ? draftFromTemplate(matched) : templates[0] ? draftFromTemplate(templates[0]) : null;
        } else if (!draft && templates.length) {
          draft = draftFromTemplate(templates[0]!);
        } else if (draft?.id && !templates.some((t) => t.id === draft!.id)) {
          draft = templates[0] ? draftFromTemplate(templates[0]) : null;
        }
        renderFilterBar();
        renderList();
        renderEditor();
      },
      (failure: unknown) => {
        if (context.signal.aborted) return;
        showError(failure instanceof Error ? failure.message : String(failure));
      },
    );
  };

  restoreBuiltins.addEventListener("click", () => {
    if (busy || !client.restoreTeamTemplates) return;
    busy = true;
    void client.restoreTeamTemplates().then(
      () => {
        busy = false;
        if (!context.signal.aborted) void reload(draft?.id);
      },
      (failure: unknown) => {
        busy = false;
        if (!context.signal.aborted) {
          showError(failure instanceof Error ? failure.message : String(failure));
        }
      },
    );
  });

  retryAgents.addEventListener("click", () => loadAgents());
  createBtn.addEventListener("click", () => {
    draft = blankTemplateDraft(defaultReadyAgentId());
    renderList();
    renderEditor();
  });
  reload();
  loadAgents();
}
