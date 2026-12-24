import { collaborationIcon } from "./collaboration-icon.js";
import type { CollaborationUserActionInput } from "./renderer-model-client.js";

export interface TeamMemberPayload {
  id: string;
  name: string;
  role: string;
  agent: string;
  childId?: string;
  child_thread_id?: string;
  display_status?: string;
  unread?: number;
}
export interface TeamTaskPayload {
  id: string;
  title: string;
  assignee: string;
  dependsOn?: string[];
  status: string;
}
export interface TeamMessagePayload {
  id: string;
  fromName?: string;
  from: string;
  to: string;
  body: string;
  at: number;
}
export interface TeamDriverPayload {
  script_id: string;
  status: string;
  phase?: string | null;
  error?: string | null;
  result?: unknown;
  tasks?: Array<{ task_id: string; title: string; status: string }>;
}
export interface TeamCardPayload {
  action?: string;
  team_id: string;
  name: string;
  goal: string;
  status: string;
  lead_thread_id?: string;
  lead?: TeamMemberPayload;
  members: TeamMemberPayload[];
  tasks: TeamTaskPayload[];
  messages: TeamMessagePayload[];
  updated_at?: number;
  driver?: TeamDriverPayload;
}
interface TeamHistoryEntry {
  id: string;
  action: string;
  at: number;
  team: TeamCardPayload;
}
interface TeamInspectionResult {
  team: TeamCardPayload;
  snapshots: TeamHistoryEntry[];
}
interface ActiveTeamSlot {
  threadId: string;
  anchor: Element;
}
export type TeamUserAction = (input: CollaborationUserActionInput) => Promise<unknown>;
interface TeamCardOptions {
  inspectTeam?: (threadId: string, teamId?: string) => Promise<unknown>;
  openThread?: (threadId: string) => Promise<unknown> | unknown;
  activeThread?: () => ActiveTeamSlot | null;
  userAction?: TeamUserAction;
}

/* ---------------------------------------------------------------------------
 * Payload extraction
 * ------------------------------------------------------------------------- */

/** Slice the balanced, quote-aware JSON object that starts at `start`. */
function sliceJsonObject(source: string, start: number): string | null {
  let depth = 0, inString = false, escaped = false;
  for (let cursor = start; cursor < source.length; cursor++) {
    const ch = source[cursor];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return source.slice(start, cursor + 1);
  }
  return null;
}

function isTeamPayload(value: unknown): value is TeamCardPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<TeamCardPayload>;
  return (
    typeof candidate.team_id === "string" &&
    typeof candidate.name === "string" &&
    Array.isArray(candidate.members) &&
    Array.isArray(candidate.tasks) &&
    Array.isArray(candidate.messages)
  );
}

export function parseTeamPayload(value: string): TeamCardPayload | null {
  if (!value.includes('"team_id"') || !value.includes('"members"') || !value.includes('"tasks"')) return null;
  for (let brace = value.indexOf("{"); brace >= 0; brace = value.indexOf("{", brace + 1)) {
    const candidate = sliceJsonObject(value, brace);
    if (!candidate?.includes('"team_id"')) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isTeamPayload(parsed)) return parsed;
    } catch {}
  }
  return null;
}

function parseInspectionResult(value: unknown): TeamInspectionResult | null {
  if (!value || typeof value !== "object") return null;
  const result = value as Partial<TeamInspectionResult>;
  if (!isTeamPayload(result.team) || !Array.isArray(result.snapshots)) return null;
  const snapshots = result.snapshots.filter(
    (entry) => entry && typeof entry === "object" && isTeamPayload((entry as TeamHistoryEntry).team),
  ) as TeamHistoryEntry[];
  return { team: result.team, snapshots };
}

/* ---------------------------------------------------------------------------
 * Presentation tables & crisp inline SVG icons
 * ------------------------------------------------------------------------- */

const STATUS_COLOR_BY_KEY: Record<string, string> = {
  ready: "#71717a",
  pending: "#71717a",
  working: "#2563eb",
  in_progress: "#2563eb",
  active: "#2563eb",
  running: "#2563eb",
  completed: "#16a34a",
  blocked: "#d97706",
  failed: "#dc2626",
  interrupted: "#d97706",
};
const stateColor = (status?: string) => STATUS_COLOR_BY_KEY[status ?? ""] ?? "#71717a";
const stateLabel = (status?: string) =>
  ({
    ready: "就绪",
    pending: "待开始",
    working: "工作中",
    in_progress: "进行中",
    running: "运行中",
    completed: "已完成",
    blocked: "等待依赖",
    failed: "失败",
    interrupted: "已中断",
    active: "协作中",
  })[status ?? ""] ?? status ?? "未知";

const actionLabel = (action?: string) =>
  ({
    team_created: "团队建立",
    task_assigned: "任务分配",
    task_updated: "任务更新",
    message_sent: "团队通信",
    message_acknowledged: "未读已清",
    task_started: "开始执行",
    member_session_ready: "会话就绪",
    task_settled: "任务结算",
    task_failed: "任务失败",
    task_cancelled: "任务取消",
    task_interrupted: "任务中断",
    task_resumed: "恢复执行",
    task_followup: "继续执行",
    task_reassigned: "任务改派",
    task_retry: "自动重试",
    script_started: "脚本启动",
    script_phase: "进入阶段",
    script_completed: "脚本完成",
    script_failed: "脚本失败",
    script_interrupted: "脚本中断",
    script_resumed: "脚本恢复",
  })[action ?? ""] ?? action ?? "实时状态";

const MEMBER_PALETTE = [
  "#2563eb",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#0891b2",
  "#db2777",
  "#4f46e5",
  "#ea580c",
];
const memberColor = (index: number) => MEMBER_PALETTE[index % MEMBER_PALETTE.length] ?? "#2563eb";

const SVG_NS = "http://www.w3.org/2000/svg";
function svgIcon(paths: string[], size = 13): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.style.flex = "none";
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const ICONS = {
  expand: () => svgIcon(["M4 6l4 4 4-4"]),
  collapse: () => svgIcon(["M4 10l4-4 4 4"]),
  plus: () => svgIcon(["M8 3.5v9", "M3.5 8h9"]),
  stop: () => svgIcon(["M4.5 4.5h7v7h-7z"]),
  play: () => svgIcon(["M5 3.5l7.5 4.5L5 12.5z"]),
  pause: () => svgIcon(["M5.5 3.5v9", "M10.5 3.5v9"]),
  history: () => svgIcon(["M3.5 8a4.5 4.5 0 1 0 1.3-3.2L3.5 6", "M3.5 3.5V6H6", "M8 5.5V8l1.8 1.2"]),
  external: () => svgIcon(["M6 4h6v6", "M12 4L4.5 11.5"]),
  chat: () => svgIcon(["M3 4.5h10v7H6.5L3 13.5z"]),
  check: () => svgIcon(["M3.5 8.5l3 3 6-6.5"]),
  alert: () => svgIcon(["M8 4v4.5", "M8 11.5h.01", "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2z"]),
  clock: () => svgIcon(["M8 4.5V8l2.5 1.5", "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2z"]),
  nodes: () => svgIcon(["M8 3v3", "M4 10v-1.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1V10", "M6.5 3h3", "M2.5 10h3v3h-3z", "M10.5 10h3v3h-3z"]),
  event: (action?: string) => {
    if (action === "task_settled" || action === "script_completed") return ICONS.check();
    if (action === "task_failed" || action === "script_failed" || action === "task_cancelled") return ICONS.alert();
    if (action === "team_created" || action === "task_assigned" || action === "task_reassigned") return ICONS.nodes();
    return ICONS.clock();
  },
};

function formatElapsed(fromMs: number, nowMs = Date.now()): string {
  const seconds = Math.max(0, Math.round((nowMs - fromMs) / 1000));
  if (seconds < 10) return "刚刚";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rem = seconds % 60;
    return rem ? `${minutes}m ${rem}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function buildShortTaskIds(tasks: TeamTaskPayload[]): Map<string, string> {
  const map = new Map<string, string>();
  tasks.forEach((task, idx) => {
    // Keep already-short human IDs like "T1" or "task-1"; compact long UUIDs into "T1", "T2", ...
    const short = /^[A-Za-z]{1,4}[-_]?\d{1,3}$/.test(task.id) ? task.id.toUpperCase() : `T${idx + 1}`;
    map.set(task.id, short);
  });
  return map;
}

/* ---------------------------------------------------------------------------
 * DOM primitives
 * ------------------------------------------------------------------------- */

function dom<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  css?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (css) node.style.cssText = css;
  return node;
}

function labeledDom<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  value: string,
  className?: string,
  css?: string,
): HTMLElementTagNameMap[K] {
  const node = dom(tag, className, css);
  node.textContent = value;
  return node;
}

function setStatusTone(node: HTMLElement, status?: string) {
  const color = stateColor(status);
  node.style.setProperty("--pill-color", color);
  node.dataset.status = status ?? "";
}

function statusPill(status?: string): HTMLElement {
  const pill = dom("span", "hm-team-pill");
  setStatusTone(pill, status);
  const dot = statusDot(status, 6);
  const label = labeledDom("span", stateLabel(status));
  pill.append(dot, label);
  return pill;
}

function updateStatusPill(pill: HTMLElement, status?: string) {
  setStatusTone(pill, status);
  const dot = pill.querySelector<HTMLElement>(".harness-mix-team-status-dot");
  if (dot) {
    dot.dataset.status = status ?? "";
    dot.style.background = stateColor(status);
  }
  const label = pill.lastElementChild;
  if (label) label.textContent = stateLabel(status);
}

function statusDot(status: string | undefined, size = 7): HTMLElement {
  const dot = dom(
    "span",
    "harness-mix-team-status-dot",
    `width:${size}px;height:${size}px;background:${stateColor(status)}`,
  );
  dot.dataset.status = status ?? "";
  return dot;
}

/** Animated progress bar (div-based so width transitions between renders). */
interface ProgressBarRefs {
  root: HTMLElement;
  fill: HTMLElement;
  set(done: number, total: number): void;
}
function progressBar(color: string, height = 4): ProgressBarRefs {
  const root = dom("div", "harness-mix-team-bar", `height:${height}px`);
  root.style.setProperty("--bar-color", color);
  const fill = dom("i", undefined, "width:0%");
  root.append(fill);
  return {
    root,
    fill,
    set(done, total) {
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      fill.style.width = `${pct}%`;
      root.title = `${done}/${total} 个任务完成`;
    },
  };
}

/* ---------------------------------------------------------------------------
 * Card actions
 * ------------------------------------------------------------------------- */

// 「打开原生会话」接线：可点态 + hover 反馈 + 失败红框闪烁（绝不静默吞错）。
function wireOpenThread(
  node: HTMLElement,
  childId: string | undefined,
  name: string,
  openThread?: TeamCardOptions["openThread"],
) {
  if (!childId || !openThread) return;
  node.style.cursor = "pointer";
  node.classList.add("harness-mix-team-clickable");
  node.title = `打开 ${name} 的原生 Harness 会话`;
  node.addEventListener("click", async () => {
    try {
      await openThread(childId);
    } catch (error) {
      console.warn("[TeamCards] 打开成员会话失败:", error);
      node.classList.add("harness-mix-team-open-failed");
      setTimeout(() => node.classList.remove("harness-mix-team-open-failed"), 1200);
    }
  });
}

function boardActionButton(
  label: string,
  title: string,
  onClick: () => void,
  options?: { tone?: string; icon?: SVGSVGElement; iconOnly?: boolean; extraClass?: string },
) {
  const cls = ["harness-mix-team-action", options?.iconOnly ? "hm-team-btn-icon" : "", options?.extraClass ?? ""]
    .filter(Boolean)
    .join(" ");
  const node = dom("button", cls);
  node.type = "button";
  node.title = title;
  if (options?.tone) {
    node.style.setProperty("--btn-tone", options.tone);
    node.classList.add("hm-team-btn-toned");
  }
  if (options?.icon) node.append(options.icon);
  if (label) node.append(document.createTextNode(label));
  node.addEventListener("click", (event) => {
    event.stopPropagation();
    event.preventDefault();
    onClick();
  });
  return node;
}

async function runBoardAction(
  userAction: TeamUserAction,
  node: HTMLElement,
  input: CollaborationUserActionInput,
) {
  node.classList.remove("harness-mix-team-open-failed");
  try {
    await userAction(input);
  } catch (error) {
    console.warn("[TeamCards] 看板操作失败:", error);
    node.classList.add("harness-mix-team-open-failed");
    node.title = `操作失败：${(error as Error)?.message ?? String(error)}`;
    setTimeout(() => node.classList.remove("harness-mix-team-open-failed"), 1800);
  }
}

function continueButton(payload: TeamCardPayload, userAction?: TeamUserAction) {
  const leadBusy = payload.lead?.display_status === "working";
  const node = boardActionButton(
    "继续协作",
    leadBusy ? "主导者回合进行中，结束后再继续" : "把中断的委派恢复为新的主导者回合",
    () => {
      if (payload.lead_thread_id) {
        void runBoardAction(userAction!, node, {
          action: "continue",
          threadId: payload.lead_thread_id,
          teamId: payload.team_id,
        });
      }
    },
    { tone: "#2563eb" },
  );
  if (leadBusy) {
    node.disabled = true;
  }
  return node;
}

/* ---------------------------------------------------------------------------
 * Stats
 * ------------------------------------------------------------------------- */

function completionOf(payload: TeamCardPayload) {
  const total = payload.tasks.length;
  const done = payload.tasks.filter((task) => task.status === "completed").length;
  const active = payload.tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status)).length;
  const waiting = payload.tasks.filter((task) => task.status === "blocked" || task.status === "pending").length;
  const failed = payload.tasks.filter((task) => task.status === "failed").length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const activePct = total ? Math.round((active / total) * 100) : 0;
  return { done, total, active, waiting, failed, pct, activePct };
}

function metricChip(count: number, label: string, tone?: string) {
  const chip = dom("span", "hm-team-metric-chip");
  if (tone) chip.style.setProperty("--chip-tone", tone);
  chip.append(labeledDom("strong", String(count)), labeledDom("span", label));
  return chip;
}

function headerStats(payload: TeamCardPayload) {
  const stats = completionOf(payload);
  const items = [
    metricChip(stats.active, "进行中", stats.active > 0 ? "#2563eb" : undefined),
    metricChip(stats.done, "完成", stats.done > 0 ? "#16a34a" : undefined),
    metricChip(stats.waiting, "等待", stats.waiting > 0 ? "#d97706" : undefined),
  ];
  if (stats.failed > 0) items.push(metricChip(stats.failed, "失败", "#dc2626"));
  return items;
}

/* ---------------------------------------------------------------------------
 * Per-member activity (derived from the task graph + event snapshots)
 * ------------------------------------------------------------------------- */

interface MemberActivity {
  active: Array<{ task: TeamTaskPayload; startedAt: number | undefined }>;
  lastEventAt: number | undefined;
  lastEventLabel: string | undefined;
}

const ACTIVE_TASK_STATUSES = new Set(["in_progress", "working", "running", "active"]);

function memberActivity(
  payload: TeamCardPayload,
  snapshots: TeamHistoryEntry[],
  memberId: string,
): MemberActivity {
  const startedAt = new Map<string, number>();
  let prev = new Map(payload.tasks.map((task) => [task.id, task.status]));
  for (const snapshot of [...snapshots].sort((a, b) => a.at - b.at)) {
    const next = new Map(snapshot.team.tasks.map((task) => [task.id, task.status]));
    for (const [taskId, status] of next) {
      const before = prev.get(taskId);
      if (before !== status && ACTIVE_TASK_STATUSES.has(status)) {
        startedAt.set(taskId, snapshot.at);
      }
    }
    prev = next;
  }
  const active = payload.tasks
    .filter((task) => task.assignee === memberId && ACTIVE_TASK_STATUSES.has(task.status))
    .map((task) => ({ task, startedAt: startedAt.get(task.id) }));
  let lastEventAt: number | undefined;
  let lastEventLabel: string | undefined;
  for (const snapshot of snapshots) {
    const touched =
      snapshot.team.tasks.some((task) => task.assignee === memberId) ||
      snapshot.team.messages.some((message) => message.from === memberId || message.to === memberId);
    if (touched) {
      lastEventAt = snapshot.at;
      lastEventLabel = actionLabel(snapshot.action);
    }
  }
  return { active, lastEventAt, lastEventLabel };
}

/* ---------------------------------------------------------------------------
 * Styles — Option 1: Codex-Native Unified Lanes & Structured Timeline
 * ------------------------------------------------------------------------- */

const TEAM_STYLE = `
.harness-mix-team-panel,
.harness-mix-team-workbench {
  --hm-bg: color-mix(in srgb, Canvas 97%, currentColor 3%);
  --hm-card: Canvas;
  --hm-subtle: color-mix(in srgb, currentColor 3.5%, transparent);
  --hm-hover: color-mix(in srgb, currentColor 6.5%, transparent);
  --hm-border: color-mix(in srgb, currentColor 11%, transparent);
  --hm-border-strong: color-mix(in srgb, currentColor 20%, transparent);
  --hm-muted: color-mix(in srgb, currentColor 58%, transparent);
  --hm-faint: color-mix(in srgb, currentColor 42%, transparent);
  box-sizing: border-box;
  color: inherit;
  font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.harness-mix-team-panel *,
.harness-mix-team-workbench * {
  box-sizing: border-box;
}
.harness-mix-team-scroll { scrollbar-width: none; }
.harness-mix-team-scroll::-webkit-scrollbar { display: none; }
.harness-mix-team-hidden { display: none !important; }
.harness-mix-team-clamp2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* --- Collapsed summary bar ------------------------------------------------ */
.harness-mix-team-panel {
  border: 1px solid var(--hm-border);
  border-radius: 14px;
  background: var(--hm-card);
  box-shadow: 0 2px 12px color-mix(in srgb, #000 5%, transparent);
  padding: 12px 14px;
  display: grid;
  gap: 10px;
  min-width: 0;
  transition: opacity .18s ease;
}
.harness-mix-team-panel[data-expanded="true"] {
  height: 0 !important;
  min-height: 0 !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  border-width: 0 !important;
  box-shadow: none !important;
  overflow: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
}
.hm-team-summary-top {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex-wrap: wrap;
}
.hm-team-summary-id {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 220px;
}
.hm-team-lead-badge-icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 10px;
  border: 1px solid var(--hm-border-strong);
  background: var(--hm-bg);
}
.hm-team-summary-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hm-team-summary-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.harness-mix-team-name {
  font-size: 14px;
  font-weight: 680;
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-eyebrow {
  font-size: 11px;
  font-weight: 600;
  color: var(--hm-muted);
  white-space: nowrap;
}
.hm-team-goal {
  font-size: 12px;
  color: var(--hm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-summary-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  margin-left: auto;
}
.harness-mix-team-open {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--hm-border-strong);
  background: var(--hm-card);
  color: inherit;
  font: 600 12px inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .15s ease, border-color .15s ease;
}
.harness-mix-team-open:hover {
  background: var(--hm-hover);
}
.harness-mix-team-summary-members {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow-x: auto;
  padding: 2px 0;
}
.hm-team-summary-chip {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-width: 140px;
  max-width: 210px;
  padding: 6px 10px;
  border-radius: 10px;
  border: 1px solid var(--hm-border);
  background: var(--hm-bg);
  flex: none;
}
.hm-team-summary-chip-copy {
  display: grid;
  min-width: 0;
  gap: 1px;
  line-height: 1.25;
}
.hm-team-summary-chip-copy strong {
  font-size: 12px;
  font-weight: 620;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-summary-chip-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--hm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-summary-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex: none;
  padding-left: 6px;
}

/* --- Expanded Workbench --------------------------------------------------- */
.harness-mix-team-workbench {
  margin: 8px 0 12px;
  border: 1px solid var(--hm-border);
  border-radius: 16px;
  background: var(--hm-bg);
  box-shadow: 0 10px 32px color-mix(in srgb, #000 7%, transparent);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: clamp(420px, 68vh, 720px);
  min-height: 360px;
  overflow: hidden;
  container-type: inline-size;
  animation: harness-mix-team-workbench-in .22s ease;
}

/* Unified single-row command header */
.hm-team-header {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  row-gap: 10px;
  padding: 12px 16px;
  background: var(--hm-card);
  border-bottom: 1px solid var(--hm-border);
}
.hm-team-header-id {
  display: grid;
  gap: 2px;
  min-width: 160px;
  flex: 1 1 220px;
  max-width: 400px;
}
.hm-team-header-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.hm-team-header-metrics {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 1 auto;
  flex-wrap: wrap;
}
.hm-team-progress-block {
  display: grid;
  gap: 4px;
  min-width: 132px;
}
.hm-team-progress-caption {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 620;
  font-variant-numeric: tabular-nums;
}
.hm-team-progress-track {
  position: relative;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 10%, transparent);
  overflow: hidden;
  display: flex;
}
.hm-team-progress-seg-done {
  height: 100%;
  background: #16a34a;
  transition: width .4s cubic-bezier(.22, .61, .36, 1);
}
.hm-team-progress-seg-active {
  height: 100%;
  background: #2563eb;
  transition: width .4s cubic-bezier(.22, .61, .36, 1);
}
.hm-team-metric-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.hm-team-metric-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 7px;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--chip-tone, var(--hm-muted));
  background: color-mix(in srgb, var(--chip-tone, currentColor) 8%, transparent);
  white-space: nowrap;
}
.hm-team-metric-chip strong {
  font-weight: 700;
}
.harness-mix-team-driver {
  display: none;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--driver-color, #2563eb) 28%, transparent);
  background: color-mix(in srgb, var(--driver-color, #2563eb) 8%, transparent);
  color: var(--driver-color, #2563eb);
  font-size: 11px;
  font-weight: 600;
  max-width: 280px;
}
.harness-mix-team-driver span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  flex: none;
  flex-wrap: wrap;
}
.hm-team-toolbar-sep {
  width: 1px;
  height: 18px;
  background: var(--hm-border);
  margin: 0 2px;
}

/* Unified buttons & pills */
.hm-team-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 620;
  line-height: 1.4;
  white-space: nowrap;
  color: var(--pill-color, var(--hm-muted));
  background: color-mix(in srgb, var(--pill-color, currentColor) 11%, transparent);
}
.harness-mix-team-status-dot {
  border-radius: 50%;
  flex: none;
  display: inline-block;
}
.harness-mix-team-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--hm-border);
  background: var(--hm-card);
  color: inherit;
  font: 550 12px inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .14s ease, border-color .14s ease, color .14s ease;
}
.harness-mix-team-action:hover:not(:disabled) {
  background: var(--hm-hover);
  border-color: var(--hm-border-strong);
}
.harness-mix-team-action:disabled {
  opacity: .42;
  cursor: not-allowed;
}
.harness-mix-team-action.hm-team-btn-toned {
  color: var(--btn-tone);
  border-color: color-mix(in srgb, var(--btn-tone) 28%, transparent);
  background: color-mix(in srgb, var(--btn-tone) 7%, transparent);
}
.harness-mix-team-action.hm-team-btn-toned:hover:not(:disabled) {
  background: color-mix(in srgb, var(--btn-tone) 13%, transparent);
  border-color: color-mix(in srgb, var(--btn-tone) 42%, transparent);
}
.harness-mix-team-action.hm-team-btn-sm {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
  border-radius: 6px;
}
.harness-mix-team-action.hm-team-btn-icon {
  width: 26px;
  height: 26px;
  padding: 0;
}
.harness-mix-team-action[aria-pressed="true"] {
  background: color-mix(in srgb, #2563eb 11%, transparent);
  border-color: color-mix(in srgb, #2563eb 36%, transparent);
  color: #2563eb;
}

/* Inline add-task form bar */
.harness-mix-team-insert-form {
  display: none;
  width: 100%;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  padding-top: 10px;
  margin-top: 2px;
  border-top: 1px solid var(--hm-border);
}
.harness-mix-team-insert-form input,
.harness-mix-team-insert-form select {
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--hm-border-strong);
  background: var(--hm-card);
  color: inherit;
  font: 12px inherit;
  outline: none;
}
.harness-mix-team-insert-form select[multiple] {
  height: auto;
  min-height: 32px;
  padding: 4px 8px;
}
.harness-mix-team-insert-form input:focus,
.harness-mix-team-insert-form select:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px color-mix(in srgb, #2563eb 16%, transparent);
}
.harness-mix-team-insert-form button[type="submit"] {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 0;
  background: currentColor;
  color: Canvas;
  font: 600 12px inherit;
  cursor: pointer;
}

/* Main two-column split body */
.harness-mix-team-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(264px, 28%, 340px);
  min-height: 0;
  overflow: hidden;
  height: 100%;
}
.hm-team-canvas {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  padding: 14px 16px 12px;
}

/* Slim horizontal Lead orchestrator bar + clean architectural connector */
.harness-mix-team-org {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  position: relative;
  padding-bottom: 14px;
}
.harness-mix-team-org::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 1.5px;
  height: 14px;
  margin-left: -0.75px;
  background: var(--hm-border-strong);
}
.harness-mix-team-lead {
  appearance: none;
  width: 100%;
  border: 1px solid var(--hm-border);
  border-radius: 12px;
  background: var(--hm-card);
  color: inherit;
  font: inherit;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 14px;
  text-align: left;
  cursor: default;
  box-shadow: 0 1px 4px color-mix(in srgb, #000 3%, transparent);
  transition: border-color .16s ease, box-shadow .16s ease;
}
.harness-mix-team-lead[data-status="working"] {
  border-color: color-mix(in srgb, #2563eb 34%, transparent);
  box-shadow: 0 2px 12px color-mix(in srgb, #2563eb 10%, transparent);
}
.hm-team-lead-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
  flex: 1;
}
.hm-team-lead-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.hm-team-lead-top strong {
  font-size: 13px;
  font-weight: 680;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-lead-tag {
  font-size: 10.5px;
  font-weight: 650;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--hm-subtle);
  color: var(--hm-muted);
  border: 1px solid var(--hm-border);
  white-space: nowrap;
}
.hm-team-lead-sub {
  font-size: 11.5px;
  color: var(--hm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Unified member lane cards */
.harness-mix-team-lanes {
  display: flex;
  gap: 12px;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 4px;
  scroll-snap-type: x proximity;
}
.harness-mix-team-lane {
  position: relative;
  flex: 1 1 0;
  min-width: 232px;
  max-width: 340px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-top: 14px;
  scroll-snap-align: start;
}
.harness-mix-team-lane::before {
  content: "";
  position: absolute;
  top: 0;
  left: 50%;
  width: 1.5px;
  height: 14px;
  margin-left: -0.75px;
  background: var(--hm-border-strong);
  transition: background-color .2s ease;
}
.harness-mix-team-lane::after {
  content: "";
  position: absolute;
  top: 0;
  left: -6px;
  right: -6px;
  height: 1.5px;
  background: var(--hm-border-strong);
}
.harness-mix-team-lane:first-child::after { left: calc(50% - 0.75px); }
.harness-mix-team-lane:last-child::after { right: calc(50% - 0.75px); }
.harness-mix-team-lane:only-child::after { display: none; }
.harness-mix-team-lane[data-status="working"]::before {
  background: color-mix(in srgb, var(--lane-color, #2563eb) 72%, transparent);
}

.hm-team-lane-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 13px;
  border: 1px solid var(--hm-border);
  background: var(--hm-card);
  box-shadow: 0 1px 5px color-mix(in srgb, #000 4%, transparent);
  overflow: hidden;
  transition: border-color .2s ease, box-shadow .2s ease;
}
.harness-mix-team-lane[data-status="working"] .hm-team-lane-shell {
  border-color: color-mix(in srgb, var(--lane-color, #2563eb) 36%, transparent);
  box-shadow: 0 4px 16px color-mix(in srgb, var(--lane-color, #2563eb) 10%, transparent);
}

/* Member header inside unified lane card */
.harness-mix-team-member {
  display: grid;
  gap: 8px;
  padding: 11px 12px 10px;
  border-bottom: 1px solid var(--hm-border);
  cursor: pointer;
  transition: background-color .15s ease;
}
.harness-mix-team-member:hover {
  background: var(--hm-subtle);
}
.hm-team-member-top {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.harness-mix-team-avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 9px;
  border: 1.5px solid color-mix(in srgb, var(--lane-color, currentColor) 36%, transparent);
  background: var(--hm-bg);
}
.hm-team-avatar-dot {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid Canvas;
}
.hm-team-member-identity {
  display: grid;
  min-width: 0;
  flex: 1;
  gap: 1px;
}
.hm-team-member-name {
  font-size: 13px;
  font-weight: 660;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-member-sub {
  font-size: 11px;
  color: var(--hm-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hm-team-member-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.hm-team-member-ask-box {
  display: none;
  align-items: center;
  gap: 5px;
  padding-top: 2px;
}
.hm-team-member-ask-box input {
  flex: 1;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--hm-border-strong);
  background: var(--hm-card);
  color: inherit;
  font: 11.5px inherit;
  outline: none;
}
.hm-team-member-ask-box input:focus {
  border-color: var(--lane-color, #2563eb);
}

/* Active task banner + progress inside member card */
.hm-team-member-active {
  display: none;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--lane-color, #2563eb) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--lane-color, #2563eb) 18%, transparent);
  font-size: 11.5px;
}
.hm-team-member-active-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 550;
}
.harness-mix-team-elapsed {
  font-size: 11px;
  font-weight: 680;
  font-variant-numeric: tabular-nums;
  color: var(--lane-color, #2563eb);
  white-space: nowrap;
}
.hm-team-member-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hm-team-member-role-line {
  font-size: 11px;
  color: var(--hm-muted);
  line-height: 1.4;
}
.hm-team-member-count {
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--hm-muted);
  white-space: nowrap;
}
.harness-mix-team-bar {
  width: 100%;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 9%, transparent);
  overflow: hidden;
  flex: 1;
}
.harness-mix-team-bar > i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--bar-color, #16a34a);
  transition: width .42s cubic-bezier(.22, .61, .36, 1);
}

/* Task list inside unified lane card */
.harness-mix-team-task-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  scrollbar-width: thin;
}
.harness-mix-team-task {
  display: grid;
  gap: 5px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--hm-border);
  background: var(--hm-bg);
  transition: border-color .2s ease, background-color .2s ease, box-shadow .2s ease;
}
.harness-mix-team-task[data-task-status="in_progress"] {
  background: var(--hm-card);
  border-color: color-mix(in srgb, var(--lane-color, #2563eb) 36%, transparent);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--lane-color, #2563eb) 8%, transparent);
}
.harness-mix-team-task[data-task-status="completed"] {
  opacity: .78;
}
.harness-mix-team-task[data-task-status="failed"] {
  border-color: color-mix(in srgb, #dc2626 35%, transparent);
}
.harness-mix-team-task[data-flash="ok"] { animation: harness-mix-team-flash-ok .9s ease; }
.harness-mix-team-task[data-flash="fail"] { animation: harness-mix-team-flash-fail .9s ease; }
.hm-team-task-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.hm-team-task-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
  color: var(--hm-muted);
  white-space: nowrap;
}
.hm-team-task-title {
  font-size: 12px;
  font-weight: 560;
  line-height: 1.42;
}
.hm-team-task-deps {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--hm-muted);
}
.hm-team-task-controls {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  padding-top: 2px;
}

/* Right structured activity & message timeline panel */
.harness-mix-team-feed {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  position: relative;
  background: var(--hm-card);
  border-left: 1px solid var(--hm-border);
}
.hm-team-feed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 8px;
  flex: none;
}
.hm-team-feed-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 680;
}
.hm-team-feed-count {
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--hm-subtle);
  color: var(--hm-muted);
}
.harness-mix-team-feed-chips {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 14px 10px;
  border-bottom: 1px solid var(--hm-border);
  flex-wrap: wrap;
  flex: none;
}
.harness-mix-team-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--hm-border);
  border-radius: 999px;
  background: transparent;
  color: var(--hm-muted);
  font: 560 11px inherit;
  padding: 3px 9px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color .14s ease, background-color .14s ease, color .14s ease;
}
.harness-mix-team-chip:hover {
  background: var(--hm-subtle);
  color: inherit;
}
.harness-mix-team-chip > i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
}
.harness-mix-team-chip[aria-pressed="true"] {
  border-color: currentColor;
  background: currentColor;
  color: Canvas;
  font-weight: 650;
}
.harness-mix-team-chip[aria-pressed="true"] > span {
  color: Canvas;
}
.harness-mix-team-feed-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-width: thin;
}
.hm-team-feed-item {
  position: relative;
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 9px;
  align-items: start;
}
.hm-team-feed-item:not(:last-child)::before {
  content: "";
  position: absolute;
  left: 9.5px;
  top: 22px;
  bottom: -10px;
  width: 1px;
  background: var(--hm-border);
}
.hm-team-feed-node {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--hm-bg);
  border: 1px solid var(--hm-border);
  color: var(--hm-muted);
  margin-top: 2px;
}
.hm-team-feed-card {
  border: 1px solid var(--hm-border);
  border-radius: 10px;
  background: var(--hm-bg);
  padding: 8px 10px;
  min-width: 0;
}
.hm-team-feed-event-card {
  padding: 6px 9px;
  background: transparent;
}
.hm-team-feed-route {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 640;
}
.hm-team-feed-time {
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--hm-faint);
  flex: none;
}
.hm-team-feed-body {
  font-size: 12px;
  line-height: 1.5;
  margin-top: 4px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: color-mix(in srgb, currentColor 86%, transparent);
}
.hm-team-feed-event-detail {
  font-size: 11.5px;
  color: var(--hm-muted);
  margin-top: 2px;
  line-height: 1.4;
}

/* Slim bottom Timeline Replay Bar */
.harness-mix-team-timeline {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 16px;
  background: var(--hm-card);
  border-top: 1px solid var(--hm-border);
  min-height: 38px;
  position: relative;
}
.harness-mix-team-timeline[data-collapsed="true"] {
  display: none;
}
.hm-team-timeline-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--hm-muted);
  white-space: nowrap;
  min-width: 108px;
  font-variant-numeric: tabular-nums;
}
.harness-mix-team-timeline input[type="range"] {
  flex: 1;
  min-width: 100px;
  accent-color: #2563eb;
  cursor: pointer;
}
.harness-mix-team-replay-hint {
  display: none;
  position: absolute;
  bottom: calc(100% + 8px);
  right: 16px;
  max-width: 260px;
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, #2563eb 34%, transparent);
  background: var(--hm-card);
  color: inherit;
  font-size: 11.5px;
  line-height: 1.45;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 14%, transparent);
  z-index: 6;
  pointer-events: none;
  animation: harness-mix-team-hint-in .22s cubic-bezier(.22, .61, .36, 1);
}

/* Member slide-over drawer */
.harness-mix-team-drawer {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--hm-card);
  animation: harness-mix-team-drawer-in .24s cubic-bezier(.22, .61, .36, 1);
  z-index: 4;
}
.harness-mix-team-drawer-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--hm-border);
  flex: none;
}
.harness-mix-team-drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 14px 14px;
  scrollbar-width: thin;
}
.harness-mix-team-drawer-section {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .04em;
  color: var(--hm-muted);
  margin: 14px 0 6px;
}
.harness-mix-team-drawer .harness-mix-team-task {
  margin-bottom: 6px;
}

/* Interactive feedback & animations */
.harness-mix-team-clickable { transition: border-color .15s ease, box-shadow .15s ease, background-color .15s ease; }
.harness-mix-team-clickable:hover {
  border-color: var(--hm-border-strong) !important;
  box-shadow: 0 3px 10px color-mix(in srgb, #000 7%, transparent) !important;
}
.harness-mix-team-open-failed {
  border-color: #dc2626 !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, #dc2626 22%, transparent) !important;
}
.harness-mix-team-status-dot[data-status="working"],
.harness-mix-team-status-dot[data-status="in_progress"],
.harness-mix-team-status-dot[data-status="active"] {
  animation: harness-mix-team-pulse 1.8s ease-in-out infinite;
}
.harness-mix-team-feed-enter { animation: harness-mix-team-feed-enter .28s ease; }

@keyframes harness-mix-team-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--lane-color, #2563eb) 42%, transparent); }
  50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--lane-color, #2563eb) 0%, transparent); }
}
@keyframes harness-mix-team-flash-ok {
  0% { box-shadow: 0 0 0 3px color-mix(in srgb, #16a34a 36%, transparent); border-color: #16a34a; }
  100% { box-shadow: 0 0 0 3px transparent; }
}
@keyframes harness-mix-team-flash-fail {
  0% { box-shadow: 0 0 0 3px color-mix(in srgb, #dc2626 36%, transparent); border-color: #dc2626; }
  100% { box-shadow: 0 0 0 3px transparent; }
}
@keyframes harness-mix-team-feed-enter {
  from { opacity: 0; transform: translateY(-5px); }
  to { opacity: 1; transform: none; }
}
@keyframes harness-mix-team-workbench-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
@keyframes harness-mix-team-drawer-in {
  from { opacity: 0; transform: translateX(14px); }
  to { opacity: 1; transform: none; }
}
@keyframes harness-mix-team-hint-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .harness-mix-team-workbench,
  .harness-mix-team-drawer,
  .harness-mix-team-feed-enter,
  .harness-mix-team-status-dot,
  .harness-mix-team-task[data-flash],
  .harness-mix-team-replay-hint { animation: none !important; }
  .harness-mix-team-bar > i,
  .hm-team-progress-seg-done,
  .hm-team-progress-seg-active,
  .harness-mix-team-task,
  .harness-mix-team-member,
  .harness-mix-team-chip,
  .harness-mix-team-clickable { transition: none !important; }
}
@container (max-width: 780px) {
  .harness-mix-team-body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) minmax(150px, 34%);
  }
  .harness-mix-team-feed {
    border-left: 0;
    border-top: 1px solid var(--hm-border);
  }
}
`;

const FALLBACK_LEAD: TeamMemberPayload = {
  id: "lead",
  name: "Team Lead",
  role: "任务拆解 · 进度协调 · 质量验收",
  agent: "codex",
  display_status: "working",
};

function buildLeadCard(lead: TeamMemberPayload, openThread?: TeamCardOptions["openThread"]) {
  const button = dom("button", "harness-mix-team-lead");
  button.type = "button";
  button.dataset.agent = lead.agent;
  button.dataset.status = lead.display_status ?? "";
  const childId = lead.childId ?? lead.child_thread_id;
  wireOpenThread(button, childId, lead.name, openThread);

  const avatar = dom("span", "hm-team-lead-badge-icon");
  avatar.dataset.status = lead.display_status ?? "";
  avatar.append(collaborationIcon(lead.agent, lead.name, 22));

  const copy = dom("span", "hm-team-lead-copy");
  const top = dom("span", "hm-team-lead-top");
  top.append(
    labeledDom("strong", lead.name),
    labeledDom("span", "主导者", "hm-team-lead-tag"),
    statusPill(lead.display_status),
  );
  const sub = labeledDom(
    "span",
    lead.role || "任务拆解 · 进度协调 · 质量验收 · 最终交付",
    "hm-team-lead-sub",
  );
  copy.append(top, sub);

  button.append(avatar, copy);
  if (childId && openThread) {
    const hint = labeledDom("span", "主会话", "hm-team-lead-tag");
    hint.prepend(ICONS.external());
    hint.style.display = "inline-flex";
    hint.style.alignItems = "center";
    hint.style.gap = "4px";
    button.append(hint);
  }
  return button;
}

/* ---------------------------------------------------------------------------
 * Detail board (expanded workbench body) — created once, updated in place
 * ------------------------------------------------------------------------- */

interface TaskCardRefs {
  root: HTMLElement;
  shortId: HTMLElement;
  title: HTMLElement;
  pill: HTMLElement;
  deps: HTMLElement;
  controls: HTMLElement;
  status: string;
}

interface MemberLaneRefs {
  lane: HTMLElement;
  card: HTMLElement;
  cardCornerDot: HTMLElement;
  doneLabel: HTMLElement;
  progress: ProgressBarRefs;
  currentTask: HTMLElement;
  elapsed: HTMLElement;
  unread: HTMLElement;
  taskList: HTMLElement;
  taskRefs: Map<string, TaskCardRefs>;
  taskOrder: string;
  status: string;
}

interface FeedEntryRefs {
  node: HTMLElement;
  related: Set<string>;
  kind: "message" | "event";
}

interface BoardRefs {
  root: HTMLElement;
  orgEl: HTMLElement;
  orgSignature: string;
  lanesEl: HTMLElement;
  lanes: Map<string, MemberLaneRefs>;
  memberOrder: string;
  feedChips: HTMLElement;
  feedList: HTMLElement;
  feedCount: HTMLElement;
  feedEntries: Map<string, FeedEntryRefs>;
  feedOrderKey: string;
  feedPlaceholder: HTMLElement | null;
  drawerHost: HTMLElement;
  drawerSignature: string;
}

function createBoard(): BoardRefs {
  const board = dom("main", "harness-mix-team-board harness-mix-team-body");
  const left = dom("section", "hm-team-canvas");
  const orgEl = dom("div", "harness-mix-team-org");
  const lanesEl = dom("div", "harness-mix-team-lanes harness-mix-team-scroll");
  left.append(orgEl, lanesEl);

  const feed = dom("aside", "harness-mix-team-feed");
  const feedHead = dom("div", "hm-team-feed-head");
  const feedTitle = dom("div", "hm-team-feed-title");
  const feedCount = labeledDom("span", "0", "hm-team-feed-count");
  feedTitle.append(document.createTextNode("团队动态"), feedCount);
  feedHead.append(feedTitle);

  const feedChips = dom("div", "harness-mix-team-feed-chips");
  const feedList = dom("div", "harness-mix-team-feed-list");
  const drawerHost = dom("div", undefined, "position:absolute;inset:0;display:none");
  feed.append(feedHead, feedChips, feedList, drawerHost);

  board.append(left, feed);
  return {
    root: board,
    orgEl,
    orgSignature: "",
    lanesEl,
    lanes: new Map(),
    memberOrder: "",
    feedChips,
    feedList,
    feedCount,
    feedEntries: new Map(),
    feedOrderKey: "",
    feedPlaceholder: null,
    drawerHost,
    drawerSignature: "",
  };
}

function buildMemberCard(
  member: TeamMemberPayload,
  index: number,
  assigned: TeamTaskPayload[],
  payload: TeamCardPayload,
  openThread?: TeamCardOptions["openThread"],
  userAction?: TeamUserAction,
  onOpenDrawer?: () => void,
): {
  card: HTMLElement;
  cornerDot: HTMLElement;
  doneLabel: HTMLElement;
  progress: ProgressBarRefs;
  currentTask: HTMLElement;
  elapsed: HTMLElement;
  unread: HTMLElement;
} {
  const color = memberColor(index);
  const done = assigned.filter((task) => task.status === "completed").length;
  const card = dom("div", "harness-mix-team-member");
  card.dataset.agent = member.agent;
  card.dataset.status = member.display_status ?? "";
  card.style.setProperty("--lane-color", color);
  card.title = "点击查看该成员的任务、事件与消息";
  card.addEventListener("click", (event) => {
    if (card.classList.contains("harness-mix-team-open-failed")) return;
    event.stopPropagation();
    onOpenDrawer?.();
  });

  const topRow = dom("div", "hm-team-member-top");
  const avatar = dom("span", "harness-mix-team-avatar");
  avatar.dataset.status = member.display_status ?? "";
  const cornerDot = dom(
    "span",
    "harness-mix-team-status-dot hm-team-avatar-dot",
    `background:${stateColor(member.display_status)}`,
  );
  cornerDot.dataset.status = member.display_status ?? "";
  avatar.append(collaborationIcon(member.agent, member.name, 22), cornerDot);

  const identity = dom("div", "hm-team-member-identity");
  identity.append(
    labeledDom("strong", member.name, "hm-team-member-name"),
    labeledDom("span", `${member.agent} · ${stateLabel(member.display_status)}`, "hm-team-member-sub"),
  );

  const actions = dom("div", "hm-team-member-actions");
  actions.addEventListener("click", (event) => event.stopPropagation());

  const askBox = dom("div", "hm-team-member-ask-box");
  askBox.addEventListener("click", (event) => event.stopPropagation());

  if (userAction && payload.lead_thread_id) {
    actions.append(
      boardActionButton(
        "追问",
        `以主导者身份向 ${member.name} 发送团队消息`,
        () => {
          if (askBox.style.display === "flex") {
            askBox.style.display = "none";
            askBox.replaceChildren();
            return;
          }
          const input = dom("input");
          input.placeholder = `向 ${member.name} 发送指令…`;
          const send = boardActionButton(
            "发送",
            "发送团队消息",
            () => {
              const message = input.value.trim();
              if (!message) return;
              void runBoardAction(userAction, send, {
                action: "message/send",
                threadId: payload.lead_thread_id!,
                teamId: payload.team_id,
                to: member.id,
                message,
              }).then(() => {
                askBox.style.display = "none";
                askBox.replaceChildren();
              });
            },
            { tone: color, extraClass: "hm-team-btn-sm" },
          );
          const cancel = boardActionButton(
            "×",
            "取消",
            () => {
              askBox.style.display = "none";
              askBox.replaceChildren();
            },
            { extraClass: "hm-team-btn-sm" },
          );
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") send.click();
            if (e.key === "Escape") cancel.click();
          });
          askBox.replaceChildren(input, send, cancel);
          askBox.style.display = "flex";
          input.focus();
        },
        { extraClass: "hm-team-btn-sm" },
      ),
    );
  }

  const childId = member.childId ?? member.child_thread_id;
  if (childId && openThread) {
    actions.append(
      boardActionButton(
        "",
        `打开 ${member.name} 的原生 Harness 会话`,
        () => {
          void openThread(childId);
        },
        { icon: ICONS.external(), iconOnly: true },
      ),
    );
  }

  topRow.append(avatar, identity, actions);

  const roleLine = labeledDom("div", member.role, "hm-team-member-role-line harness-mix-team-clamp2");
  roleLine.title = member.role;

  // 当前执行中的任务 + 实时计时条（无活跃任务时隐藏）
  const currentTask = dom("div", "hm-team-member-active");
  const currentTitle = labeledDom("span", "", "hm-team-member-active-title");
  const elapsed = labeledDom("span", "", "harness-mix-team-elapsed");
  currentTask.append(currentTitle, elapsed);

  const foot = dom("div", "hm-team-member-foot");
  const progress = progressBar(color, 4);
  progress.set(done, assigned.length);
  const doneLabel = labeledDom("span", `${done}/${assigned.length}`, "hm-team-member-count");
  const unread = dom("span", undefined, "display:inline-flex;align-items:center;gap:4px");
  foot.append(progress.root, doneLabel, unread);

  card.append(topRow, roleLine, currentTask, foot, askBox);
  return { card, cornerDot, doneLabel, progress, currentTask, elapsed, unread };
}

function buildTaskCard(
  task: TeamTaskPayload,
  payload: TeamCardPayload,
  shortIds: Map<string, string>,
  userAction?: TeamUserAction,
): TaskCardRefs {
  const card = dom("article", "harness-mix-team-task");
  card.dataset.taskId = task.id;
  card.dataset.taskStatus = task.status;

  const topRow = dom("div", "hm-team-task-top");
  const shortId = labeledDom("span", shortIds.get(task.id) ?? task.id.slice(0, 6), "hm-team-task-id");
  shortId.title = `任务 ID：${task.id}`;
  const pill = statusPill(task.status);
  pill.style.marginLeft = "auto";
  topRow.append(shortId, pill);

  const title = labeledDom("div", task.title, "hm-team-task-title harness-mix-team-clamp2");
  title.title = task.title;

  const deps = dom("div", "hm-team-task-deps");
  updateTaskDeps(deps, task, shortIds);

  const controls = dom("div", "hm-team-task-controls");
  renderTaskControls(controls, task, payload, userAction);

  card.append(topRow, title);
  if (deps.textContent) card.append(deps);
  if (controls.childElementCount) card.append(controls);
  return { root: card, shortId, title, pill, deps, controls, status: task.status };
}

function updateTaskDeps(deps: HTMLElement, task: TeamTaskPayload, shortIds: Map<string, string>) {
  if (!task.dependsOn?.length) {
    deps.textContent = "";
    deps.style.display = "none";
    return;
  }
  const labels = task.dependsOn.map((id) => shortIds.get(id) ?? id.slice(0, 6));
  deps.textContent = `依赖 ${labels.join(", ")}`;
  deps.style.display = "inline-flex";
}

function renderTaskControls(
  controls: HTMLElement,
  task: TeamTaskPayload,
  payload: TeamCardPayload,
  userAction?: TeamUserAction,
) {
  controls.replaceChildren();
  if (!userAction || !payload.lead_thread_id) return;
  const assignee = payload.members.find((member) => member.id === task.assignee);
  if (task.status === "in_progress") {
    controls.append(
      boardActionButton(
        "取消",
        "取消该任务并停止成员会话",
        () => {
          if (window.confirm(`取消任务「${task.title}」？运行中的成员会话将被停止。`)) {
            void runBoardAction(userAction, controls, {
              action: "task/cancel",
              threadId: payload.lead_thread_id!,
              teamId: payload.team_id,
              taskId: task.id,
            });
          }
        },
        { tone: "#dc2626", extraClass: "hm-team-btn-sm" },
      ),
    );
  } else if (task.status === "failed" || task.status === "interrupted") {
    controls.append(
      boardActionButton(
        task.status === "failed" ? "重试" : "恢复",
        `把任务重新派给 ${assignee?.name ?? "原成员"}`,
        () => {
          void runBoardAction(userAction, controls, {
            action: "task/reassign",
            threadId: payload.lead_thread_id!,
            teamId: payload.team_id,
            taskId: task.id,
            memberId: task.assignee,
          });
        },
        { tone: "#d97706", extraClass: "hm-team-btn-sm" },
      ),
      boardActionButton(
        "改派",
        "改派给其他成员",
        () => {
          const select = dom(
            "select",
            undefined,
            "height:24px;font:560 11px inherit;padding:0 6px;border-radius:6px;border:1px solid var(--hm-border-strong);color:inherit;background:Canvas;max-width:124px;min-width:0",
          );
          select.append(new Option("改派给…", ""));
          for (const candidate of payload.members) {
            if (candidate.id !== task.assignee) select.append(new Option(candidate.name, candidate.id));
          }
          const go = boardActionButton(
            "确定",
            "执行改派",
            () => {
              if (select.value) {
                void runBoardAction(userAction, controls, {
                  action: "task/reassign",
                  threadId: payload.lead_thread_id!,
                  teamId: payload.team_id,
                  taskId: task.id,
                  memberId: select.value,
                });
              }
            },
            { tone: "#2563eb", extraClass: "hm-team-btn-sm" },
          );
          controls.replaceChildren(
            select,
            go,
            boardActionButton(
              "×",
              "取消改派",
              () => renderTaskControls(controls, task, payload, userAction),
              { extraClass: "hm-team-btn-sm" },
            ),
          );
        },
        { extraClass: "hm-team-btn-sm" },
      ),
    );
  }
}

function buildMemberLane(
  member: TeamMemberPayload,
  index: number,
  payload: TeamCardPayload,
  refs: {
    openThread?: TeamCardOptions["openThread"] | undefined;
    userAction?: TeamUserAction | undefined;
    onOpenDrawer: () => void;
  },
): MemberLaneRefs {
  const color = memberColor(index);
  const assigned = payload.tasks.filter((task) => task.assignee === member.id);
  const lane = dom("div", "harness-mix-team-lane");
  lane.dataset.memberId = member.id;
  lane.dataset.status = member.display_status ?? "";
  lane.style.setProperty("--lane-color", color);

  const shell = dom("div", "hm-team-lane-shell");
  const cardRefs = buildMemberCard(
    member,
    index,
    assigned,
    payload,
    refs.openThread,
    refs.userAction,
    refs.onOpenDrawer,
  );
  const taskList = dom("div", "harness-mix-team-task-list");
  shell.append(cardRefs.card, taskList);
  lane.append(shell);

  return {
    lane,
    card: cardRefs.card,
    cardCornerDot: cardRefs.cornerDot,
    doneLabel: cardRefs.doneLabel,
    progress: cardRefs.progress,
    currentTask: cardRefs.currentTask,
    elapsed: cardRefs.elapsed,
    unread: cardRefs.unread,
    taskList,
    taskRefs: new Map(),
    taskOrder: "",
    status: member.display_status ?? "",
  };
}

/* ---------------------------------------------------------------------------
 * Structured feed (messages + contextualized snapshot events)
 * ------------------------------------------------------------------------- */

interface FeedEntry {
  key: string;
  at: number;
  kind: "message" | "event";
  related: Set<string>;
  detail?: string;
  message?: TeamMessagePayload;
  snapshot?: TeamHistoryEntry;
}

function collectFeedEntries(
  payload: TeamCardPayload,
  lead: TeamMemberPayload,
  snapshots: TeamHistoryEntry[],
  shortIds: Map<string, string>,
): FeedEntry[] {
  const entries: FeedEntry[] = [];
  const memberById = new Map(payload.members.map((m) => [m.id, m]));
  const memberIds = new Set(memberById.keys());

  for (const message of payload.messages) {
    const related = new Set<string>();
    if (memberIds.has(message.from)) related.add(message.from);
    if (message.to === "*") {
      for (const id of memberIds) related.add(id);
    } else if (memberIds.has(message.to)) {
      related.add(message.to);
    }
    const key = message.id
      ? `m:${message.id}`
      : `m:${message.from}>${message.to}:${message.at}:${message.body.length}`;
    entries.push({ key, at: message.at || 0, kind: "message", related, message });
  }

  const events = snapshots.filter((snapshot) => snapshot.action !== "message_sent");
  const sorted = [...events].sort((a, b) => a.at - b.at);
  let prev = new Map<string, { status: string; assignee: string; title: string }>();

  for (let i = 0; i < sorted.length; i++) {
    const snapshot = sorted[i]!;
    const next = new Map(
      snapshot.team.tasks.map((task) => [
        task.id,
        { status: task.status, assignee: task.assignee, title: task.title },
      ]),
    );
    const related = new Set<string>();
    const changes: string[] = [];

    for (const [taskId, after] of next) {
      const before = prev.get(taskId);
      const tag = shortIds.get(taskId) ?? taskId.slice(0, 6);
      const assigneeName = memberById.get(after.assignee)?.name ?? after.assignee;
      if (!before) {
        if (memberIds.has(after.assignee)) related.add(after.assignee);
        changes.push(`${tag}「${after.title}」→ ${assigneeName}`);
      } else if (before.status !== after.status) {
        if (memberIds.has(after.assignee)) related.add(after.assignee);
        changes.push(`${tag}「${after.title}」${stateLabel(after.status)}`);
      } else if (before.assignee !== after.assignee) {
        if (memberIds.has(after.assignee)) related.add(after.assignee);
        if (memberIds.has(before.assignee)) related.add(before.assignee);
        changes.push(`${tag} 改派给 ${assigneeName}`);
      }
    }
    prev = next;

    let detail: string | undefined;
    if (changes.length) {
      detail = changes.slice(0, 2).join("；") + (changes.length > 2 ? ` 等 ${changes.length} 项` : "");
    } else if (snapshot.action === "team_created") {
      detail = `${snapshot.team.members.length} 位成员加入「${snapshot.team.name}」`;
    } else if (snapshot.team.driver?.phase && snapshot.action.startsWith("script_")) {
      detail = `编排阶段：${snapshot.team.driver.phase}`;
    }

    entries.push({
      key: `e:${snapshot.id ?? `${snapshot.action}:${snapshot.at}:${i}`}`,
      at: snapshot.at || 0,
      kind: "event",
      related,
      ...(detail ? { detail } : {}),
      snapshot,
    });
  }
  void lead;
  return entries.sort((a, b) => b.at - a.at);
}

function buildFeedEntryNode(
  entry: FeedEntry,
  payload: TeamCardPayload,
  lead: TeamMemberPayload,
): HTMLElement {
  const item = dom("article", "hm-team-feed-item");

  if (entry.kind === "event") {
    const snapshot = entry.snapshot!;
    const iconNode = dom("span", "hm-team-feed-node");
    iconNode.append(ICONS.event(snapshot.action));

    const card = dom("div", "hm-team-feed-card hm-team-feed-event-card");
    const head = dom("div", "hm-team-feed-route");
    head.append(labeledDom("span", actionLabel(snapshot.action)));
    if (snapshot.at > 0) {
      head.append(
        labeledDom(
          "span",
          new Date(snapshot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          "hm-team-feed-time",
        ),
      );
    }
    card.append(head);
    if (entry.detail) {
      card.append(labeledDom("div", entry.detail, "hm-team-feed-event-detail"));
    }
    item.append(iconNode, card);
    return item;
  }

  const message = entry.message!;
  const sender = message.from === "lead" ? lead : payload.members.find((m) => m.id === message.from);
  const receiver = message.to === "lead" ? lead : payload.members.find((m) => m.id === message.to);

  const iconNode = dom("span", "hm-team-feed-node");
  iconNode.append(ICONS.chat());

  const card = dom("div", "hm-team-feed-card");
  const route = dom("div", "hm-team-feed-route");
  if (sender) route.append(collaborationIcon(sender.agent, sender.name, 15));
  route.append(
    labeledDom(
      "span",
      message.fromName ?? sender?.name ?? message.from,
      undefined,
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
    ),
    labeledDom("span", "→", undefined, "opacity:.45;font-weight:400"),
  );
  if (receiver) route.append(collaborationIcon(receiver.agent, receiver.name, 15));
  route.append(
    labeledDom(
      "span",
      message.to === "*" ? "全体" : receiver?.name ?? message.to,
      undefined,
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
    ),
  );
  if (message.at > 0) {
    route.append(
      labeledDom(
        "span",
        new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        "hm-team-feed-time",
      ),
    );
  }
  card.append(route, labeledDom("div", message.body, "hm-team-feed-body"));
  item.append(iconNode, card);
  return item;
}

/* ---------------------------------------------------------------------------
 * Member slide-over drawer
 * ------------------------------------------------------------------------- */

function buildDrawer(
  payload: TeamCardPayload,
  lead: TeamMemberPayload,
  snapshots: TeamHistoryEntry[],
  member: TeamMemberPayload,
  index: number,
  shortIds: Map<string, string>,
  refs: { openThread?: TeamCardOptions["openThread"] | undefined; onClose: () => void },
): HTMLElement {
  const color = memberColor(index);
  const drawer = dom("div", "harness-mix-team-drawer");
  const head = dom("div", "harness-mix-team-drawer-head");

  const avatar = dom("span", "harness-mix-team-avatar");
  avatar.style.setProperty("--lane-color", color);
  avatar.dataset.status = member.display_status ?? "";
  const corner = dom(
    "span",
    "harness-mix-team-status-dot hm-team-avatar-dot",
    `background:${stateColor(member.display_status)}`,
  );
  corner.dataset.status = member.display_status ?? "";
  avatar.append(collaborationIcon(member.agent, member.name, 22), corner);

  const copy = dom("div", "hm-team-member-identity");
  copy.append(
    labeledDom("strong", member.name, "hm-team-member-name"),
    labeledDom("span", `${member.role} · ${stateLabel(member.display_status)}`, "hm-team-member-sub"),
  );

  head.append(avatar, copy);
  const childId = member.childId ?? member.child_thread_id;
  if (childId && refs.openThread) {
    head.append(
      boardActionButton(
        "会话",
        `打开 ${member.name} 的原生 Harness 会话`,
        () => {
          void refs.openThread!(childId);
        },
        { tone: color, icon: ICONS.external(), extraClass: "hm-team-btn-sm" },
      ),
    );
  }
  head.append(
    boardActionButton("×", "关闭成员详情", refs.onClose, { extraClass: "hm-team-btn-sm" }),
  );

  const body = dom("div", "harness-mix-team-drawer-body");
  const assigned = payload.tasks.filter((task) => task.assignee === member.id);
  const activity = memberActivity(payload, snapshots, member.id);

  body.append(labeledDom("div", "进行中", "harness-mix-team-drawer-section"));
  if (activity.active.length) {
    for (const item of activity.active) {
      const row = dom(
        "div",
        undefined,
        "display:flex;align-items:baseline;gap:8px;padding:6px 9px;border-radius:8px;background:var(--hm-bg);border:1px solid var(--hm-border);margin-bottom:6px;font-size:12px",
      );
      const started = item.startedAt ? formatElapsed(item.startedAt) : "";
      row.append(
        labeledDom("span", item.task.title, undefined, "flex:1;min-width:0;overflow-wrap:anywhere"),
        started
          ? labeledDom("span", started, undefined, `font-size:11px;font-weight:650;color:${color};white-space:nowrap`)
          : "",
      );
      body.append(row);
    }
  } else {
    body.append(labeledDom("div", "当前没有进行中的任务。", undefined, "font-size:12px;color:var(--hm-muted);padding:4px 0"));
  }

  body.append(labeledDom("div", `任务（${assigned.length}）`, "harness-mix-team-drawer-section"));
  if (assigned.length) {
    for (const task of assigned) body.append(buildTaskCard(task, payload, shortIds).root);
  } else {
    body.append(labeledDom("div", "等待主导者分配任务", undefined, "font-size:12px;color:var(--hm-muted);padding:4px 0"));
  }

  const memberEvents = snapshots
    .filter(
      (snapshot) =>
        snapshot.team.tasks.some((task) => task.assignee === member.id) ||
        snapshot.team.messages.some((message) => message.from === member.id || message.to === member.id),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
  body.append(labeledDom("div", `最近事件（${memberEvents.length}）`, "harness-mix-team-drawer-section"));
  if (memberEvents.length) {
    for (const snapshot of memberEvents) {
      const row = dom("div", undefined, "display:flex;align-items:center;gap:8px;padding:5px 0;font-size:12px;border-top:1px solid var(--hm-border)");
      row.append(
        ICONS.event(snapshot.action),
        labeledDom("span", actionLabel(snapshot.action), undefined, "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"),
        labeledDom(
          "span",
          new Date(snapshot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          "hm-team-feed-time",
        ),
      );
      body.append(row);
    }
  } else {
    body.append(labeledDom("div", "暂无事件记录。", undefined, "font-size:12px;color:var(--hm-muted);padding:4px 0"));
  }

  const memberMessages = payload.messages
    .filter((message) => message.from === member.id || message.to === member.id || message.to === "*")
    .sort((a, b) => b.at - a.at);
  body.append(labeledDom("div", `相关消息（${memberMessages.length}）`, "harness-mix-team-drawer-section"));
  if (memberMessages.length) {
    for (const message of memberMessages.slice(0, 30)) {
      const direction = message.from === member.id ? "发出" : "收到";
      const counterpart = message.from === member.id ? message.to : message.fromName ?? message.from;
      const row = dom("div", "hm-team-feed-card", "margin-bottom:6px");
      const meta = dom("div", "hm-team-feed-route");
      meta.append(
        labeledDom(
          "span",
          `${direction} · ${counterpart === "*" ? "全体" : counterpart === "lead" ? lead.name : counterpart}`,
          undefined,
          "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
        ),
        labeledDom(
          "span",
          new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          "hm-team-feed-time",
        ),
      );
      row.append(meta, labeledDom("div", message.body, "hm-team-feed-body"));
      body.append(row);
    }
  } else {
    body.append(labeledDom("div", "暂无相关消息。", undefined, "font-size:12px;color:var(--hm-muted);padding:4px 0"));
  }

  drawer.append(head, body);
  return drawer;
}

/* ---------------------------------------------------------------------------
 * Board in-place update
 * ------------------------------------------------------------------------- */

interface BoardUpdateOptions {
  payload: TeamCardPayload;
  snapshots: TeamHistoryEntry[];
  openThread?: TeamCardOptions["openThread"] | undefined;
  userAction?: TeamUserAction | undefined;
  feedFilter: string;
  selectedMemberId: string | null;
  onSelectMember: (memberId: string | null) => void;
}

function updateBoard(refs: BoardRefs, options: BoardUpdateOptions) {
  const { payload, snapshots } = options;
  const lead = payload.lead ?? FALLBACK_LEAD;
  const shortIds = buildShortTaskIds(payload.tasks);

  // --- org header (slim lead bar) ---
  const orgSignature = `${lead.name}:${lead.agent}:${lead.display_status ?? ""}:${lead.role}:${lead.childId ?? lead.child_thread_id ?? ""}`;
  if (refs.orgSignature !== orgSignature) {
    refs.orgSignature = orgSignature;
    refs.orgEl.replaceChildren(buildLeadCard(lead, options.openThread));
  }

  // --- lanes (rebuild only when the roster itself changes) ---
  const memberOrder = payload.members.map((member) => member.id).join(",");
  if (memberOrder !== refs.memberOrder) {
    refs.memberOrder = memberOrder;
    refs.lanes.clear();
    refs.lanesEl.replaceChildren();
    payload.members.forEach((member, index) => {
      const laneRefs = buildMemberLane(member, index, payload, {
        openThread: options.openThread,
        userAction: options.userAction,
        onOpenDrawer: () => options.onSelectMember(member.id),
      });
      refs.lanes.set(member.id, laneRefs);
      refs.lanesEl.append(laneRefs.lane);
    });
    if (!payload.members.length) {
      refs.lanesEl.append(
        labeledDom("div", "尚未添加团队成员。", undefined, "font-size:12px;color:var(--hm-muted);padding:16px"),
      );
    }
  }

  payload.members.forEach((member, index) => {
    const laneRefs = refs.lanes.get(member.id);
    if (!laneRefs) return;
    const color = memberColor(index);
    const assigned = payload.tasks.filter((task) => task.assignee === member.id);
    const done = assigned.filter((task) => task.status === "completed").length;

    laneRefs.lane.dataset.status = member.display_status ?? "";
    laneRefs.card.dataset.status = member.display_status ?? "";
    laneRefs.cardCornerDot.style.background = stateColor(member.display_status);
    laneRefs.cardCornerDot.dataset.status = member.display_status ?? "";
    const subEl = laneRefs.card.querySelector(".hm-team-member-sub");
    if (subEl) subEl.textContent = `${member.agent} · ${stateLabel(member.display_status)}`;
    laneRefs.doneLabel.textContent = `${done}/${assigned.length}`;
    laneRefs.progress.set(done, assigned.length);

    // 未读徽标：可操作时给「已读」按钮，否则胶囊。
    laneRefs.unread.replaceChildren();
    if (member.unread) {
      if (options.userAction && payload.lead_thread_id) {
        const ack = boardActionButton(
          `💬${member.unread} 已读`,
          `把 ${member.name} 名下 ${member.unread} 条未送达消息标记为已读`,
          () => {
            void runBoardAction(options.userAction!, ack, {
              action: "message/ack",
              threadId: payload.lead_thread_id!,
              teamId: payload.team_id,
              memberId: member.id,
            });
          },
          { tone: "#2563eb", extraClass: "hm-team-btn-sm" },
        );
        laneRefs.unread.append(ack);
      } else {
        laneRefs.unread.append(
          labeledDom(
            "span",
            `💬${member.unread}`,
            "hm-team-pill",
            "--pill-color:#2563eb",
          ),
        );
      }
    }

    // 当前执行中的任务 + 已耗时
    const activity = memberActivity(payload, snapshots, member.id);
    if (activity.active.length) {
      const titles = activity.active.map((item) => item.task.title).join(" / ");
      laneRefs.currentTask.style.display = "grid";
      laneRefs.currentTask.firstElementChild!.textContent = titles;
      const startedAt = activity.active.reduce<number | undefined>((earliest, item) => {
        if (item.startedAt === undefined) return earliest;
        return earliest === undefined ? item.startedAt : Math.min(earliest, item.startedAt);
      }, undefined);
      if (startedAt !== undefined) {
        laneRefs.elapsed.dataset.from = String(startedAt);
        laneRefs.elapsed.textContent = formatElapsed(startedAt);
      } else {
        delete laneRefs.elapsed.dataset.from;
        laneRefs.elapsed.textContent = "进行中";
      }
    } else {
      laneRefs.currentTask.style.display = "none";
      delete laneRefs.elapsed.dataset.from;
    }

    // 任务卡 keyed 更新
    const taskOrder = assigned.map((task) => task.id).join(",");
    if (taskOrder !== laneRefs.taskOrder) {
      laneRefs.taskOrder = taskOrder;
      laneRefs.taskList.replaceChildren();
      for (const task of assigned) {
        let taskRefs = laneRefs.taskRefs.get(task.id);
        if (!taskRefs) {
          taskRefs = buildTaskCard(task, payload, shortIds, options.userAction);
          taskRefs.root.style.setProperty("--lane-color", color);
          laneRefs.taskRefs.set(task.id, taskRefs);
        } else {
          taskRefs.root.style.setProperty("--lane-color", color);
          taskRefs.shortId.textContent = shortIds.get(task.id) ?? task.id.slice(0, 6);
          updateTaskDeps(taskRefs.deps, task, shortIds);
        }
        laneRefs.taskList.append(taskRefs.root);
      }
      for (const [id, taskRefs] of laneRefs.taskRefs) {
        if (!assigned.some((task) => task.id === id)) {
          taskRefs.root.remove();
          laneRefs.taskRefs.delete(id);
        }
      }
    }
    for (const task of assigned) {
      const taskRefs = laneRefs.taskRefs.get(task.id);
      if (!taskRefs) continue;
      if (taskRefs.status !== task.status) {
        const previous = taskRefs.status;
        taskRefs.status = task.status;
        taskRefs.root.dataset.taskStatus = task.status;
        updateStatusPill(taskRefs.pill, task.status);
        renderTaskControls(taskRefs.controls, task, payload, options.userAction);
        if (taskRefs.controls.childElementCount && !taskRefs.controls.parentElement) {
          taskRefs.root.append(taskRefs.controls);
        }
        taskRefs.root.removeAttribute("data-flash");
        if (task.status === "completed" && !ACTIVE_TASK_STATUSES.has(previous)) {
          taskRefs.root.dataset.flash = "ok";
        } else if (task.status === "failed" && previous !== "failed") {
          taskRefs.root.dataset.flash = "fail";
        }
        setTimeout(() => taskRefs.root.removeAttribute("data-flash"), 950);
      } else {
        taskRefs.title.textContent = task.title;
        taskRefs.title.title = task.title;
      }
    }
    if (!assigned.length) {
      if (!laneRefs.taskList.childElementCount) {
        laneRefs.taskList.append(
          labeledDom(
            "div",
            "等待主导者分配任务",
            undefined,
            "font-size:11.5px;color:var(--hm-faint);padding:16px 4px;text-align:center",
          ),
        );
      }
    } else if (
      laneRefs.taskList.childElementCount === 1 &&
      !laneRefs.taskRefs.has((laneRefs.taskList.firstElementChild as HTMLElement).dataset.taskId ?? "")
    ) {
      laneRefs.taskList.replaceChildren();
      for (const task of assigned) laneRefs.taskList.append(laneRefs.taskRefs.get(task.id)!.root);
    }
  });

  // --- filter chips (All, Messages, then each member) ---
  const chipsSignature = `${payload.members.map((member) => member.id).join(",")}|${options.feedFilter}`;
  if (refs.feedChips.dataset.signature !== chipsSignature) {
    refs.feedChips.dataset.signature = chipsSignature;
    refs.feedChips.replaceChildren();

    const makeChip = (id: string, label: string, dotColor?: string) => {
      const chip = dom("button", "harness-mix-team-chip");
      chip.type = "button";
      chip.dataset.filterId = id;
      if (dotColor) chip.append(dom("i", undefined, `background:${dotColor}`));
      chip.append(
        labeledDom("span", label, undefined, "max-width:88px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"),
      );
      chip.setAttribute("aria-pressed", options.feedFilter === id ? "true" : "false");
      chip.addEventListener("click", () => setFeedFilter(refs, options, id));
      return chip;
    };

    refs.feedChips.append(makeChip("all", "全部"), makeChip("messages", "消息"));
    payload.members.forEach((member, index) => {
      refs.feedChips.append(makeChip(member.id, member.name, memberColor(index)));
    });
  } else {
    for (const chip of refs.feedChips.children) {
      const el = chip as HTMLElement;
      el.setAttribute("aria-pressed", options.feedFilter === el.dataset.filterId ? "true" : "false");
    }
  }

  // --- feed (keyed prepend, newest first) ---
  const entries = collectFeedEntries(payload, lead, snapshots, shortIds);
  refs.feedCount.textContent = String(entries.length);
  const orderKey = entries.map((entry) => entry.key).join(",");
  if (orderKey !== refs.feedOrderKey) {
    refs.feedOrderKey = orderKey;
    const fresh: HTMLElement[] = [];
    for (const entry of entries) {
      if (refs.feedEntries.has(entry.key)) {
        refs.feedEntries.get(entry.key)!.related = entry.related;
        continue;
      }
      const node = buildFeedEntryNode(entry, payload, lead);
      node.classList.add("harness-mix-team-feed-enter");
      setTimeout(() => node.classList.remove("harness-mix-team-feed-enter"), 350);
      refs.feedEntries.set(entry.key, { node, related: entry.related, kind: entry.kind });
      fresh.push(node);
    }
    for (const [key, entryRefs] of refs.feedEntries) {
      if (!entries.some((entry) => entry.key === key)) {
        entryRefs.node.remove();
        refs.feedEntries.delete(key);
      }
    }
    const wasScrolled = refs.feedList.scrollTop > 4;
    const desired = entries.map((entry) => refs.feedEntries.get(entry.key)!.node);
    for (let i = 0; i < desired.length; i++) {
      if (refs.feedList.children[i] !== desired[i]) {
        refs.feedList.insertBefore(desired[i]!, refs.feedList.children[i] ?? null);
      }
    }
    if (wasScrolled && fresh.length) {
      const grown = fresh.reduce((sum, node) => sum + node.offsetHeight, 0);
      refs.feedList.scrollTop += grown;
    }
  }

  for (const [, entryRefs] of refs.feedEntries) {
    const hidden =
      options.feedFilter === "messages"
        ? entryRefs.kind !== "message"
        : options.feedFilter !== "all" && !entryRefs.related.has(options.feedFilter);
    entryRefs.node.classList.toggle("harness-mix-team-hidden", hidden);
  }

  if (!entries.length) {
    if (!refs.feedPlaceholder) {
      refs.feedPlaceholder = labeledDom(
        "div",
        "成员交接、审查请求和执行事件会实时显示在这里。",
        undefined,
        "font-size:12px;line-height:1.55;color:var(--hm-faint);padding:12px 0",
      );
      refs.feedList.append(refs.feedPlaceholder);
    }
  } else if (refs.feedPlaceholder) {
    refs.feedPlaceholder.remove();
    refs.feedPlaceholder = null;
  }

  // --- member drawer ---
  const memberIndex = options.selectedMemberId
    ? payload.members.findIndex((member) => member.id === options.selectedMemberId)
    : -1;
  const member = memberIndex >= 0 ? payload.members[memberIndex] : null;
  if (!member) {
    refs.drawerHost.style.display = "none";
    refs.drawerHost.replaceChildren();
    refs.drawerSignature = "";
    return;
  }
  const signature = JSON.stringify([
    member.id,
    member.name,
    member.role,
    member.display_status,
    member.unread,
    payload.tasks
      .map((task) => (task.assignee === member.id ? `${task.id}:${task.status}:${task.title}` : null))
      .filter(Boolean),
    payload.messages
      .filter((message) => message.from === member.id || message.to === member.id)
      .map((message) => `${message.id ?? message.at}:${message.body.length}`),
    snapshots
      .filter((snapshot) => snapshot.team.tasks.some((task) => task.assignee === member.id))
      .map((snapshot) => `${snapshot.id}:${snapshot.action}`),
  ]);
  if (refs.drawerHost.style.display === "none" || signature !== refs.drawerSignature) {
    refs.drawerSignature = signature;
    refs.drawerHost.replaceChildren(
      buildDrawer(payload, lead, snapshots, member, memberIndex, shortIds, {
        openThread: options.openThread,
        onClose: () => options.onSelectMember(null),
      }),
    );
    refs.drawerHost.style.display = "block";
  }
}

function setFeedFilter(refs: BoardRefs, options: BoardUpdateOptions, filter: string) {
  options.feedFilter = filter;
  updateBoard(refs, options);
}

/* ---------------------------------------------------------------------------
 * Collapsed summary panel (replaces itself seamlessly when expanded)
 * ------------------------------------------------------------------------- */

function renderSummary(
  payload: TeamCardPayload,
  open: () => void,
  openThread?: TeamCardOptions["openThread"],
  userAction?: TeamUserAction,
) {
  const panel = dom("section", "harness-mix-team-panel");
  panel.dataset.teamId = payload.team_id;
  panel.dataset.teamStatus = payload.status;

  const top = dom("div", "hm-team-summary-top");
  const identity = dom("div", "hm-team-summary-id");
  const lead = payload.lead ?? FALLBACK_LEAD;

  const leadIcon = dom("span", "hm-team-lead-badge-icon");
  leadIcon.append(collaborationIcon(lead.agent, lead.name, 22));

  const copy = dom("div", "hm-team-summary-copy");
  const titleRow = dom("div", "hm-team-summary-title-row");
  const title = labeledDom("strong", payload.name, "harness-mix-team-name");
  const pill = statusPill(payload.status);
  titleRow.append(title, pill);

  if (payload.driver?.status === "running" || payload.driver?.status === "interrupted") {
    const driverText =
      payload.driver.status === "running"
        ? `编排${payload.driver.phase ? `：${payload.driver.phase}` : ""}`
        : "编排已中断";
    titleRow.append(labeledDom("span", driverText, "hm-team-eyebrow"));
  }
  const goal = labeledDom("span", payload.goal, "hm-team-goal");
  goal.title = payload.goal;
  copy.append(titleRow, goal);
  identity.append(leadIcon, copy);

  const right = dom("div", "hm-team-summary-right");
  const stats = completionOf(payload);
  const metrics = dom("div", "hm-team-metric-chips");
  metrics.append(
    metricChip(stats.done, `/${stats.total} 完成`, stats.done > 0 ? "#16a34a" : undefined),
    ...(stats.active > 0 ? [metricChip(stats.active, "进行中", "#2563eb")] : []),
    ...(stats.failed > 0 ? [metricChip(stats.failed, "失败", "#dc2626")] : []),
  );
  right.append(metrics);

  if (
    userAction &&
    payload.lead_thread_id &&
    payload.tasks.some((task) => ["interrupted", "pending"].includes(task.status))
  ) {
    right.append(continueButton(payload, userAction));
  }

  const button = dom("button", "harness-mix-team-open");
  button.type = "button";
  button.textContent = "展开详情";
  button.append(ICONS.expand());
  button.addEventListener("click", open);
  right.append(button);

  top.append(identity, right);

  const members = dom("div", "harness-mix-team-summary-members harness-mix-team-scroll");
  payload.members.forEach((member, index) => {
    const color = memberColor(index);
    const chip = dom("span", "hm-team-summary-chip");
    chip.title = `${member.name} · ${member.role}`;
    chip.dataset.status = member.display_status ?? "";
    chip.style.setProperty("--lane-color", color);
    wireOpenThread(chip, member.childId ?? member.child_thread_id, member.name, openThread);
    if (chip.classList.contains("harness-mix-team-clickable")) {
      chip.title = `${member.name} · ${member.role} · 点击打开原生会话`;
    }

    const icon = dom("span", "harness-mix-team-avatar", "width:26px;height:26px;border-radius:7px");
    icon.style.setProperty("--lane-color", color);
    icon.dataset.status = member.display_status ?? "";
    const dot = dom(
      "span",
      "harness-mix-team-status-dot hm-team-avatar-dot",
      `width:8px;height:8px;background:${stateColor(member.display_status)}`,
    );
    dot.dataset.status = member.display_status ?? "";
    icon.append(collaborationIcon(member.agent, member.name, 17), dot);

    const label = dom("span", "hm-team-summary-chip-copy");
    label.append(labeledDom("strong", member.name));
    const meta = dom("span", "hm-team-summary-chip-meta");
    meta.append(
      labeledDom("span", stateLabel(member.display_status), undefined, `color:${stateColor(member.display_status)};font-weight:600`),
      document.createTextNode("·"),
      labeledDom("span", member.role, undefined, "overflow:hidden;text-overflow:ellipsis"),
    );
    if (member.unread) {
      meta.append(labeledDom("span", `💬${member.unread}`, undefined, "color:#2563eb;font-weight:700;flex:none"));
    }
    label.append(meta);
    chip.append(icon, label);
    members.append(chip);
  });

  const progressWrap = dom("div", "hm-team-summary-progress");
  const progress = progressBar("#16a34a", 5);
  progress.set(stats.done, stats.total);
  progress.root.style.width = "72px";
  progressWrap.append(
    progress.root,
    labeledDom("span", `${stats.pct}%`, "hm-team-member-count"),
  );
  members.append(progressWrap);

  panel.append(top, members);
  return panel;
}

/* ---------------------------------------------------------------------------
 * Installer
 * ------------------------------------------------------------------------- */

const SCAN_SELECTOR =
  '[data-testid*="tool"], [data-turn-key], [data-local-conversation-item-target-ids], pre[data-testid*="tool"]';
const DISPLAY_SENTINEL = "__empty__";
const REFRESH_INTERVAL_MS = 1500;
const PLAYBACK_STEP_MS = 800;
const ELAPSED_TICK_MS = 10000;
const SCAN_DEBOUNCE_MS = 150;
const REPLAY_HINT_DISMISS_MS = 8000;

export function installTeamCards(options: TeamCardOptions = {}) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return { scan: () => {}, dispose: () => {} };
  }
  const style = dom("style");
  style.dataset.harnessMixTeamStyle = "true";
  style.textContent = TEAM_STYLE;
  (document.head || document.documentElement).append(style);

  let disposed = false;
  let workbench: HTMLElement | null = null;
  let expandedSource: HTMLElement | null = null;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  let playTimer: ReturnType<typeof setInterval> | null = null;
  let activeTimer: ReturnType<typeof setInterval> | null = null;
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;
  let activePanel: HTMLElement | null = null;
  let activeSignature = "";
  let activeThreadId = "";
  let activeRefreshPending = false;
  const panelSignatures = new WeakMap<Element, string>();

  const tickElapsed = () => {
    for (const node of document.querySelectorAll<HTMLElement>(".harness-mix-team-elapsed[data-from]")) {
      node.textContent = formatElapsed(Number(node.dataset.from));
    }
  };

  const closeWorkbench = () => {
    if (expandedSource) {
      delete expandedSource.dataset.expanded;
      expandedSource = null;
    }
    workbench?.remove();
    workbench = null;
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = null;
    if (playTimer) clearInterval(playTimer);
    playTimer = null;
    if (elapsedTimer) clearInterval(elapsedTimer);
    elapsedTimer = null;
  };

  const openWorkbench = (seed: TeamCardPayload) => {
    if (workbench?.dataset.teamId === seed.team_id) {
      closeWorkbench();
      return;
    }
    closeWorkbench();
    const source = [...document.querySelectorAll<HTMLElement>(".harness-mix-team-panel")].find(
      (node) => node.dataset.teamId === seed.team_id,
    );
    if (!source?.parentElement) return;

    // Collapse the summary card seamlessly so the expanded workbench owns the single header.
    source.dataset.expanded = "true";
    expandedSource = source;

    workbench = dom("section", "harness-mix-team-workbench");
    workbench.dataset.teamId = seed.team_id;
    workbench.dataset.teamSource = source.dataset.teamSource ?? "tool";

    let current = seed;
    let snapshots: TeamHistoryEntry[] = [];
    let index = -1;
    let feedFilter = "all";
    let selectedMemberId: string | null = null;
    let timelineOpen = false;

    // --- Unified Single-Row Command Header ---
    const header = dom("header", "hm-team-header");

    const idBlock = dom("div", "hm-team-header-id");
    const nameRow = dom("div", "hm-team-header-title-row");
    const teamName = labeledDom("strong", current.name, "harness-mix-team-name");
    const teamPill = statusPill(current.status);
    const driverStrip = dom("div", "harness-mix-team-driver");
    const driverState = labeledDom("span", "", undefined, "font-weight:700");
    const driverPhase = labeledDom("span", "");
    const driverSteps = labeledDom("span", "", undefined, "opacity:.78");
    driverStrip.append(driverState, driverPhase, driverSteps);
    nameRow.append(teamName, teamPill, driverStrip);

    const subtitle = labeledDom("div", current.goal, "hm-team-goal");
    subtitle.title = current.goal;
    idBlock.append(nameRow, subtitle);

    // Center metrics: segmented progress bar + compact status chips
    const metricsBlock = dom("div", "hm-team-header-metrics");
    const progressBlock = dom("div", "hm-team-progress-block");
    const progressCaption = dom("div", "hm-team-progress-caption");
    const progressRatio = labeledDom("span", "0/0 完成");
    const progressPct = labeledDom("span", "0%", undefined, "color:var(--hm-muted)");
    progressCaption.append(progressRatio, progressPct);
    const progressTrack = dom("div", "hm-team-progress-track");
    const segDone = dom("i", "hm-team-progress-seg-done", "width:0%");
    const segActive = dom("i", "hm-team-progress-seg-active", "width:0%");
    progressTrack.append(segDone, segActive);
    progressBlock.append(progressCaption, progressTrack);

    const statsWrap = dom("div", "hm-team-metric-chips");
    metricsBlock.append(progressBlock, statsWrap);

    // Right toolbar: action buttons + replay toggle + collapse
    const toolbar = dom("div", "hm-team-toolbar");
    const headerActions = dom("div", undefined, "display:flex;align-items:center;gap:6px;flex-wrap:wrap");
    const replayToggle = boardActionButton(
      "回放",
      "展开或收起团队历史时间轴",
      () => {
        timelineOpen = !timelineOpen;
        syncTimelineVisibility();
      },
      { icon: ICONS.history() },
    );
    const collapseBtn = boardActionButton("收起详情", "收起团队详情并回到摘要卡片", closeWorkbench, {
      icon: ICONS.collapse(),
      extraClass: "harness-mix-team-back",
    });
    toolbar.append(headerActions, dom("span", "hm-team-toolbar-sep"), replayToggle, collapseBtn);

    // Inline add-task drawer form inside header (survives 1.5s polling)
    const insertForm = dom("form", "harness-mix-team-insert-form");
    const taskTitle = dom("input");
    taskTitle.placeholder = "任务标题";
    taskTitle.required = true;
    taskTitle.maxLength = 160;
    taskTitle.style.cssText = "flex:1 1 150px;min-width:130px";
    const taskDescription = dom("input");
    taskDescription.placeholder = "任务描述（将发给指定成员）";
    taskDescription.required = true;
    taskDescription.style.cssText = "flex:2 1 200px;min-width:180px";
    const assignee = dom("select");
    assignee.title = "执行成员";
    assignee.style.cssText = "max-width:160px";
    const dependency = dom("select");
    dependency.multiple = true;
    dependency.title = "依赖任务（可多选）";
    dependency.size = 2;
    dependency.style.cssText = "max-width:180px";
    const saveTask = dom("button");
    saveTask.type = "submit";
    saveTask.textContent = "添加到任务图";
    const insertStatus = labeledDom("span", "", undefined, "font-size:11.5px;color:#dc2626");
    const fillInsertOptions = () => {
      assignee.replaceChildren(
        ...current.members.map((member) => {
          const option = dom("option");
          option.value = member.id;
          option.textContent = `${member.name} · ${member.agent}`;
          return option;
        }),
      );
      dependency.replaceChildren(
        ...current.tasks.map((task) => {
          const option = dom("option");
          option.value = task.id;
          option.textContent = task.title;
          return option;
        }),
      );
    };
    insertForm.append(taskTitle, taskDescription, assignee, dependency, saveTask, insertStatus);
    insertForm.addEventListener("submit", async (formEvent) => {
      formEvent.preventDefault();
      if (!options.userAction || !current.lead_thread_id) return;
      saveTask.disabled = true;
      insertStatus.textContent = "";
      try {
        await options.userAction({
          action: "task/insert",
          threadId: current.lead_thread_id,
          teamId: current.team_id,
          title: taskTitle.value.trim(),
          description: taskDescription.value.trim(),
          memberId: assignee.value,
          dependsOn: [...dependency.selectedOptions].map((option) => option.value),
        });
        insertForm.style.display = "none";
        insertForm.reset();
      } catch (error) {
        insertStatus.textContent = (error as Error)?.message ?? String(error);
      } finally {
        saveTask.disabled = false;
      }
    });

    header.append(idBlock, metricsBlock, toolbar, insertForm);

    // --- Body ---
    const content = dom("div", undefined, "min-height:0;overflow:hidden");

    // --- Slim Bottom Timeline Scrubber Bar ---
    const timeline = dom("footer", "harness-mix-team-timeline");
    const eventLabel = labeledDom("span", "● 实时状态", "hm-team-timeline-label");
    eventLabel.title = "拖动滑杆回看团队历史；「实时」回到最新状态";
    const range = dom("input");
    range.type = "range";
    range.min = "0";
    range.max = "0";
    range.value = "0";
    range.title = "回放团队历史快照";
    const live = boardActionButton("实时", "回到最新实时状态", () => {
      dismissReplayHint();
      index = -1;
      render();
    }, { extraClass: "hm-team-btn-sm" });
    const play = boardActionButton("播放", "自动回放团队历史快照", () => {
      dismissReplayHint();
      if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
        play.textContent = "播放";
        return;
      }
      if (snapshots.length < 2) return;
      index = index < 0 ? 0 : index;
      play.textContent = "暂停";
      render();
      playTimer = setInterval(() => {
        if (index >= snapshots.length - 1) {
          if (playTimer) clearInterval(playTimer);
          playTimer = null;
          index = -1;
          play.textContent = "播放";
        } else {
          index++;
        }
        render();
      }, PLAYBACK_STEP_MS);
    }, { icon: ICONS.play(), extraClass: "hm-team-btn-sm" });
    const replayHint = dom("div", "harness-mix-team-replay-hint");
    replayHint.textContent = "拖动滑杆可逐步回看团队协作历史，或点击「播放」自动演示。";
    timeline.append(eventLabel, range, live, play, replayHint);

    const syncTimelineVisibility = () => {
      const show = timelineOpen || index >= 0;
      timeline.dataset.collapsed = show ? "false" : "true";
      replayToggle.setAttribute("aria-pressed", show ? "true" : "false");
    };
    syncTimelineVisibility();

    workbench.append(header, content, timeline);
    source.after(workbench);

    const boardRefs = createBoard();
    const boardOptions = (): BoardUpdateOptions => ({
      payload: index >= 0 ? snapshots[index]!.team : current,
      snapshots: index >= 0 ? snapshots.slice(0, index + 1) : snapshots,
      openThread: async (threadId: string) => {
        closeWorkbench();
        await options.openThread?.(threadId);
      },
      userAction: options.userAction,
      feedFilter,
      selectedMemberId,
      onSelectMember: (memberId: string | null) => {
        selectedMemberId = memberId;
        render();
      },
    });

    let renderedSignature = "";
    let replayHintShown = false;
    let replayHintTimer: ReturnType<typeof setTimeout> | null = null;
    const dismissReplayHint = () => {
      replayHint.style.display = "none";
      if (replayHintTimer !== null) {
        clearTimeout(replayHintTimer);
        replayHintTimer = null;
      }
    };
    range.addEventListener("pointerdown", dismissReplayHint);
    range.addEventListener("input", () => {
      index = Number(range.value);
      syncTimelineVisibility();
      render();
    });

    const render = () => {
      const visible = index >= 0 ? snapshots[index]!.team : current;
      const signature = JSON.stringify([
        visible.updated_at,
        visible.status,
        visible.lead?.display_status,
        visible.members.map((member) => `${member.id}:${member.display_status}:${member.unread ?? 0}`),
        visible.tasks.map((task) => `${task.id}:${task.status}`),
        visible.messages.length,
        snapshots.length,
        index,
        selectedMemberId,
        feedFilter,
        visible.driver
          ? [
              visible.driver.status,
              visible.driver.phase ?? null,
              visible.driver.error ?? null,
              (visible.driver.tasks ?? []).map((task) => task.status).join(","),
            ]
          : null,
      ]);
      updateBoard(boardRefs, boardOptions());
      if (signature === renderedSignature) return;
      renderedSignature = signature;

      teamName.textContent = visible.name;
      subtitle.textContent = visible.goal;
      subtitle.title = visible.goal;
      updateStatusPill(teamPill, visible.status);

      const driver = visible.driver;
      driverStrip.style.display = driver ? "inline-flex" : "none";
      if (driver) {
        const color = stateColor(driver.status);
        driverStrip.style.setProperty("--driver-color", color);
        driverState.textContent = `编排 ${stateLabel(driver.status)}`;
        driverPhase.textContent = driver.phase ? `· 阶段：${driver.phase}` : "";
        const scriptTasks = driver.tasks ?? [];
        driverSteps.textContent = scriptTasks.length
          ? `· 脚本任务 ${scriptTasks.filter((task) => task.status === "completed").length}/${scriptTasks.length}`
          : "";
        driverStrip.title =
          driver.status === "failed" && driver.error
            ? `脚本错误：${driver.error}`
            : `编排脚本 ${driver.script_id} · ${stateLabel(driver.status)}`;
      }

      const completion = completionOf(visible);
      progressRatio.textContent = `${completion.done}/${completion.total} 完成`;
      progressPct.textContent = `${completion.pct}%`;
      segDone.style.width = `${completion.pct}%`;
      segActive.style.width = `${Math.min(100 - completion.pct, completion.activePct)}%`;
      progressTrack.title = `${completion.done}/${completion.total} 完成 · ${completion.active} 进行中`;
      statsWrap.replaceChildren(...headerStats(visible));

      const actions: HTMLElement[] = [];
      if (options.userAction && visible.lead_thread_id && index < 0) {
        if (visible.tasks.some((task) => ["interrupted", "pending"].includes(task.status))) {
          actions.push(continueButton(visible, options.userAction));
        }
        if (
          visible.lead?.display_status === "working" ||
          visible.tasks.some((task) => task.status === "in_progress")
        ) {
          const stop = boardActionButton(
            "中断团队",
            "停止主导者与运行中的成员；之后可继续协作",
            () => {
              void runBoardAction(options.userAction!, stop, {
                action: "interrupt",
                threadId: visible.lead_thread_id!,
                teamId: visible.team_id,
              });
            },
            { tone: "#d97706", icon: ICONS.stop() },
          );
          actions.push(stop);
        }
        actions.push(
          boardActionButton(
            "新增任务",
            "给现有团队任务图新增一项任务",
            () => {
              if (insertForm.style.display === "none" || !insertForm.style.display) {
                fillInsertOptions();
                insertForm.style.display = "flex";
                taskTitle.focus();
              } else {
                insertForm.style.display = "none";
              }
            },
            { icon: ICONS.plus() },
          ),
        );
      }
      headerActions.replaceChildren(...actions);

      range.max = String(Math.max(0, snapshots.length - 1));
      range.value = String(index >= 0 ? index : Math.max(0, snapshots.length - 1));
      replayToggle.disabled = snapshots.length < 2;
      eventLabel.textContent =
        index >= 0 && snapshots[index]
          ? `${actionLabel(snapshots[index]!.action)} · ${new Date(snapshots[index]!.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : "● 实时状态";
      if (!replayHintShown && snapshots.length >= 2 && timelineOpen) {
        replayHintShown = true;
        replayHint.style.display = "block";
        replayHintTimer = setTimeout(dismissReplayHint, REPLAY_HINT_DISMISS_MS);
      }
    };

    if (!content.childElementCount) content.append(boardRefs.root);

    const refresh = async () => {
      if (!options.inspectTeam || !seed.lead_thread_id || !workbench) return;
      try {
        const result = parseInspectionResult(await options.inspectTeam(seed.lead_thread_id, seed.team_id));
        if (!result || !workbench) return;
        current = result.team;
        snapshots = result.snapshots;
        render();
      } catch {}
    };

    render();
    void refresh();
    refreshTimer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    elapsedTimer = setInterval(tickElapsed, ELAPSED_TICK_MS);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && workbench) closeWorkbench();
  };
  document.addEventListener("keydown", onKey);

  const scan = () => {
    if (disposed) return;
    for (const candidate of document.querySelectorAll<HTMLElement>(SCAN_SELECTOR)) {
      if (candidate.closest(".harness-mix-team-panel,.harness-mix-team-workbench")) continue;
      const payload = parseTeamPayload(candidate.textContent ?? "");
      if (!payload) continue;
      if (
        [...candidate.querySelectorAll<HTMLElement>(SCAN_SELECTOR)].some((child) =>
          parseTeamPayload(child.textContent ?? ""),
        )
      ) {
        continue;
      }
      const signature = `${payload.updated_at ?? 0}:${payload.tasks.length}:${payload.messages.length}:${payload.members.map((member) => member.display_status).join(",")}`;
      if (panelSignatures.get(candidate) === signature) continue;
      const panel = renderSummary(payload, () => openWorkbench(payload), options.openThread, options.userAction);
      if (workbench?.dataset.teamId === payload.team_id) {
        panel.dataset.expanded = "true";
        expandedSource = panel;
      }
      if (candidate.tagName === "PRE") {
        if (!candidate.dataset.harnessMixTeamDisplay) {
          candidate.dataset.harnessMixTeamDisplay = candidate.style.display || DISPLAY_SENTINEL;
        }
        candidate.style.display = "none";
        if (candidate.nextElementSibling?.classList.contains("harness-mix-team-panel")) {
          candidate.nextElementSibling.remove();
        }
        candidate.after(panel);
      } else {
        candidate.querySelector(":scope > .harness-mix-team-panel")?.remove();
        candidate.append(panel);
      }
      panelSignatures.set(candidate, signature);
    }
  };

  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleScan = () => {
    if (disposed || scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, SCAN_DEBOUNCE_MS);
  };

  const removeActivePanel = () => {
    if (workbench?.dataset.teamSource === "active-thread") closeWorkbench();
    activePanel?.remove();
    activePanel = null;
    activeSignature = "";
    activeThreadId = "";
  };

  const refreshActiveTeam = async () => {
    if (disposed || activeRefreshPending || !options.inspectTeam || !options.activeThread) return;
    const context = options.activeThread();
    if (!context?.anchor.isConnected) {
      removeActivePanel();
      return;
    }
    activeRefreshPending = true;
    try {
      const result = parseInspectionResult(await options.inspectTeam(context.threadId));
      if (disposed) return;
      const latest = options.activeThread();
      if (!latest || latest.threadId !== context.threadId || !latest.anchor.isConnected) {
        removeActivePanel();
        return;
      }
      if (!result) {
        removeActivePanel();
        return;
      }
      const payload = result.team;
      const signature = `${context.threadId}:${payload.team_id}:${payload.updated_at ?? 0}:${payload.tasks.length}:${payload.messages.length}:${payload.lead?.display_status}:${payload.members.map((member) => member.display_status).join(",")}:${payload.tasks.map((task) => task.status).join(",")}`;
      const inlinePanel = [...document.querySelectorAll<HTMLElement>(".harness-mix-team-panel")].find(
        (node) => node !== activePanel && node.dataset.teamId === payload.team_id,
      );
      if (inlinePanel) {
        removeActivePanel();
        return;
      }
      if (activePanel?.isConnected && activeSignature === signature && activeThreadId === context.threadId) {
        return;
      }
      // If the workbench for this active-thread team is currently open, it already
      // polls itself every 1.5s; don't destroy and re-mount the workbench on summary refresh.
      const workbenchAlreadyOpen =
        workbench?.dataset.teamId === payload.team_id &&
        workbench.dataset.teamSource === "active-thread";
      if (workbenchAlreadyOpen && activePanel?.isConnected) {
        const replacement = renderSummary(
          payload,
          () => openWorkbench(payload),
          options.openThread,
          options.userAction,
        );
        replacement.classList.add("harness-mix-team-launcher");
        replacement.dataset.teamSource = "active-thread";
        replacement.dataset.expanded = "true";
        replacement.style.cssText += ";margin:8px 16px 0;flex:none;position:relative;z-index:11";
        activePanel.replaceWith(replacement);
        activePanel = replacement;
        expandedSource = replacement;
        activeSignature = signature;
        activeThreadId = context.threadId;
        return;
      }

      removeActivePanel();
      activePanel = renderSummary(payload, () => openWorkbench(payload), options.openThread, options.userAction);
      activePanel.classList.add("harness-mix-team-launcher");
      activePanel.dataset.teamSource = "active-thread";
      activePanel.style.cssText += ";margin:8px 16px 0;flex:none;position:relative;z-index:11";
      const parent = latest.anchor.parentElement;
      if (!parent) {
        removeActivePanel();
        return;
      }
      parent.insertBefore(activePanel, latest.anchor);
      activeSignature = signature;
      activeThreadId = context.threadId;
    } catch {
      removeActivePanel();
    } finally {
      activeRefreshPending = false;
    }
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  scan();
  void refreshActiveTeam();
  activeTimer = setInterval(() => void refreshActiveTeam(), REFRESH_INTERVAL_MS);

  return {
    scan,
    close: closeWorkbench,
    dispose() {
      disposed = true;
      observer.disconnect();
      if (scanTimer !== null) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      if (activeTimer) clearInterval(activeTimer);
      activeTimer = null;
      if (elapsedTimer) clearInterval(elapsedTimer);
      elapsedTimer = null;
      removeActivePanel();
      closeWorkbench();
      style.remove();
      document.removeEventListener("keydown", onKey);
      document.querySelectorAll(".harness-mix-team-panel").forEach((node) => node.remove());
      document.querySelectorAll<HTMLElement>("[data-harness-mix-team-display]").forEach((node) => {
        node.style.display =
          node.dataset.harnessMixTeamDisplay === DISPLAY_SENTINEL ? "" : node.dataset.harnessMixTeamDisplay ?? "";
        delete node.dataset.harnessMixTeamDisplay;
      });
    },
  };
}
