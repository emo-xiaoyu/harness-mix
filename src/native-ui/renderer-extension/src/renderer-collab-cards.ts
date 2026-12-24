import { type HostThreadId, hostThreadIdSchema } from "@harnessmix/shared-contracts";
import { openRendererThread } from "./renderer-fork-control.js";
import { collaborationIcon } from "./collaboration-icon.js";

export interface CollabCardPayload {
  task_id?: string;
  parent_thread_id?: string;
  child_thread_id?: string;
  agent_type?: string;
  status?: string;
  display_status?: string;
  task?: string;
  result?: string;
  diff?: string;
  digest?: string;
  branch?: string;
  workspace?: { mode: string; cwd?: string; branch?: string };
  applied?: boolean;
}

export interface CollabCardOptions {
  openThread?: (threadId: HostThreadId) => Promise<void>;
  reviewWorkspace?: (threadId: string) => Promise<{
    patch: string;
    digest: string;
    hasConflict?: boolean;
    conflictingFiles?: string[];
  }>;
  applyWorkspace?: (threadId: string, digest?: string) => Promise<{ patch: string; digest: string }>;
  continueCollab?: (threadId: string, taskId?: string) => Promise<unknown>;
}

const COLLAB_CARD_STYLE = `
.harness-mix-collab-actions {
  --hmc-border: color-mix(in srgb, currentColor 12%, transparent);
  --hmc-border-strong: color-mix(in srgb, currentColor 22%, transparent);
  --hmc-surface: color-mix(in srgb, currentColor 4%, transparent);
  --hmc-hover: color-mix(in srgb, currentColor 8%, transparent);
  --hmc-muted: color-mix(in srgb, currentColor 58%, transparent);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--hmc-border);
  background: var(--hmc-surface);
  font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", system-ui, sans-serif;
  color: inherit;
}
.hmc-agent-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 2px 4px;
  border-radius: 999px;
  border: 1px solid var(--hmc-border);
  background: Canvas;
  font-size: 11.5px;
  font-weight: 620;
}
.hmc-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 620;
  color: var(--hmc-tone, var(--hmc-muted));
  background: color-mix(in srgb, var(--hmc-tone, currentColor) 12%, transparent);
}
.hmc-branch-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--hmc-muted);
  background: color-mix(in srgb, currentColor 6%, transparent);
}
.hmc-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--hmc-border);
  background: Canvas;
  color: inherit;
  font: 560 12px inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .14s ease, border-color .14s ease;
}
.hmc-btn:hover:not(:disabled) {
  background: var(--hmc-hover);
  border-color: var(--hmc-border-strong);
}
.hmc-btn:disabled {
  opacity: .5;
  cursor: not-allowed;
}
.hmc-btn-amber {
  border-color: color-mix(in srgb, #d97706 34%, transparent);
  background: color-mix(in srgb, #d97706 9%, transparent);
  color: #d97706;
}
.hmc-btn-amber:hover:not(:disabled) {
  background: color-mix(in srgb, #d97706 15%, transparent);
}
.hmc-btn-green {
  border-color: color-mix(in srgb, #16a34a 36%, transparent);
  background: color-mix(in srgb, #16a34a 9%, transparent);
  color: #16a34a;
}
.hmc-btn-green:hover:not(:disabled) {
  background: color-mix(in srgb, #16a34a 15%, transparent);
}
.hmc-error-note {
  width: 100%;
  font-size: 11.5px;
  color: #dc2626;
  padding: 4px 2px 0;
}
.harness-mix-collab-diff-wrap {
  width: 100%;
  display: none;
  margin-top: 4px;
}
`;

const STATUS_META: Record<string, { label: string; color: string }> = {
  completed: { label: "已完成", color: "#16a34a" },
  running: { label: "执行中", color: "#2563eb" },
  working: { label: "执行中", color: "#2563eb" },
  in_progress: { label: "执行中", color: "#2563eb" },
  interrupted: { label: "已中断", color: "#d97706" },
  failed: { label: "失败", color: "#dc2626" },
  cancelled: { label: "已取消", color: "#71717a" },
};

/** Locate the embedded task JSON inside a transcript block, if any. */
export function parseCollabPayload(text: string): CollabCardPayload | null {
  if (!text || (!text.includes("child_thread_id") && !text.includes("task_id") && !text.includes("Agent 协作"))) {
    return null;
  }
  const start = text.lastIndexOf("{", text.indexOf('"task_id"'));
  if (start < 0) return null;
  // 括号配平提取（尊重字符串字面量）：内嵌 JSON 可能携带嵌套对象（workspace），
  // 旧的懒匹配正则在首个 `}` 截断导致嵌套负载永远解析失败
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < text.length; index += 1) {
    const ch = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index + 1;
        break;
      }
    }
  }
  if (end < 0) return null;
  try {
    const raw = JSON.parse(text.slice(start, end)) as Record<string, unknown>;
    if (!raw || typeof raw !== "object" || !(raw.task_id || raw.child_thread_id)) return null;
    // 转录内嵌 JSON 是不可信内容（任何被模型读取/回显的文本都能注入）：
    // 只保留已知字段、必须为 string、长度封顶，杜绝类型混淆与超长负载
    const payload: CollabCardPayload = {};
    for (const key of [
      "task_id",
      "parent_thread_id",
      "child_thread_id",
      "agent_type",
      "status",
      "display_status",
      "task",
      "result",
      "digest",
      "branch",
    ] as const) {
      const value = raw[key];
      if (typeof value === "string") payload[key] = value.slice(0, 2000);
    }
    if (typeof raw.diff === "string") payload.diff = raw.diff.slice(0, 200_000);
    if (raw.workspace && typeof raw.workspace === "object") {
      const ws = raw.workspace as Record<string, unknown>;
      payload.workspace = {
        mode: typeof ws.mode === "string" ? ws.mode.slice(0, 64) : "",
        ...(typeof ws.cwd === "string" ? { cwd: ws.cwd.slice(0, 1024) } : {}),
        ...(typeof ws.branch === "string" ? { branch: ws.branch.slice(0, 256) } : {}),
      };
    }
    if (typeof raw.applied === "boolean") payload.applied = raw.applied;
    return payload;
  } catch {}
  return null;
}

const DIFF_ROW_COLORS: Array<{ prefix: string; skipPrefix: string; background: string; color: string }> = [
  { prefix: "+", skipPrefix: "+++", background: "#22c55e1a", color: "#16a34a" },
  { prefix: "-", skipPrefix: "---", background: "#ef44441a", color: "#dc2626" },
];

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Render a unified diff as colored, escaped HTML rows. */
export function formatDiffHtml(diff: string): string {
  if (!diff) return '<div style="padding:10px;opacity:.6;font-size:12px">暂无文件改动</div>';
  const rows = diff.split(/\r?\n/).map((line) => {
    let background = "transparent";
    let color = "inherit";
    const rule = DIFF_ROW_COLORS.find(
      (entry) => line.startsWith(entry.prefix) && !line.startsWith(entry.skipPrefix),
    );
    if (rule) {
      background = rule.background;
      color = rule.color;
    } else if (line.startsWith("@@")) {
      background = "#8888881a";
      color = "#64748b";
    }
    return `<div style="background:${background};color:${color};padding:1px 10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre">${escapeHtml(line) || " "}</div>`;
  });
  return `<div style="font-size:12px;line-height:1.5;max-height:360px;overflow:auto;border-radius:8px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:Canvas;margin-top:4px;padding:4px 0">${rows.join("")}</div>`;
}

function errorMessage(error: unknown): string {
  return (error as Error)?.message || String(error);
}

export function installCollabCards(options: CollabCardOptions = {}) {
  if (typeof document === "undefined") {
    return { scan: () => {}, dispose: () => {} };
  }
  let style: HTMLStyleElement | null = null;
  const styleHost = document.head || document.documentElement;
  if (typeof document.createElement === "function" && styleHost && typeof styleHost.append === "function") {
    style = document.createElement("style");
    style.dataset.harnessMixCollabStyle = "true";
    style.textContent = COLLAB_CARD_STYLE;
    styleHost.append(style);
  }

  let disposed = false;
  const alreadyEnhanced = new WeakSet<Element>();
  const jumpToThread = options.openThread ?? ((threadId: HostThreadId) => openRendererThread(threadId));

  const buildResumeControl = (payload: CollabCardPayload): HTMLElement | null => {
    if (payload.status !== "interrupted" || !payload.parent_thread_id || !options.continueCollab) {
      return null;
    }
    const resumeBtn = document.createElement("button");
    resumeBtn.type = "button";
    resumeBtn.className = "harness-mix-collab-resume hmc-btn hmc-btn-amber";
    resumeBtn.textContent = "▶ 恢复此任务";
    resumeBtn.title = "恢复中断的委派：主导者会收到恢复指令（不重放已完成副作用）";
    resumeBtn.addEventListener("click", async (clickEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      resumeBtn.disabled = true;
      try {
        await options.continueCollab!(payload.parent_thread_id!, payload.task_id);
        resumeBtn.textContent = "✓ 已下发恢复指令";
      } catch (err) {
        resumeBtn.disabled = false;
        resumeBtn.textContent = "▶ 恢复失败（重试）";
        resumeBtn.title = `恢复失败：${errorMessage(err)}`;
      }
    });
    return resumeBtn;
  };

  const buildJumpControl = (payload: CollabCardPayload, agent: string): HTMLElement | null => {
    if (!payload.child_thread_id) return null;
    const childId = payload.child_thread_id;
    const jumpBtn = document.createElement("button");
    jumpBtn.type = "button";
    jumpBtn.className = "harness-mix-collab-jump hmc-btn";
    // agent 来自转录内嵌 JSON（不可信内容），绝不能进 innerHTML —— 用 textContent 构建
    const jumpLabel = document.createElement("span");
    jumpLabel.append("↗ 查看 ");
    const jumpAgent = document.createElement("b");
    jumpAgent.textContent = `@${agent}`;
    jumpLabel.append(jumpAgent, " 会话");
    jumpBtn.append(jumpLabel);
    jumpBtn.title = `切换定位至子任务会话 (${childId})`;
    jumpBtn.addEventListener("click", async (clickEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      const parsed = hostThreadIdSchema.safeParse(childId);
      if (parsed.success) {
        try {
          await jumpToThread(parsed.data);
        } catch (err) {
          console.warn("[CollabCard] Jump to thread failed:", err);
        }
      }
    });
    return jumpBtn;
  };

  const buildWorkspaceControls = (payload: CollabCardPayload, errorSlot: HTMLElement): HTMLElement[] => {
    if (!payload.diff && payload.workspace?.mode !== "worktree") return [];
    const parts: HTMLElement[] = [];

    const diffContainer = document.createElement("div");
    diffContainer.className = "harness-mix-collab-diff-wrap";
    if (payload.diff) {
      diffContainer.innerHTML = formatDiffHtml(payload.diff);
    }

    const toggleDiffBtn = document.createElement("button");
    toggleDiffBtn.type = "button";
    toggleDiffBtn.className = "harness-mix-collab-diff-toggle hmc-btn";
    toggleDiffBtn.textContent = "查看产物 Diff";
    toggleDiffBtn.addEventListener("click", async (clickEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      const isHidden = diffContainer.style.display !== "block";
      if (isHidden && !diffContainer.innerHTML.trim() && payload.child_thread_id && options.reviewWorkspace) {
        toggleDiffBtn.textContent = "加载 Diff 中…";
        try {
          const review = await options.reviewWorkspace(payload.child_thread_id);
          diffContainer.innerHTML = formatDiffHtml(review.patch);
        } catch (err) {
          const failNote = document.createElement("div");
          failNote.className = "hmc-error-note";
          failNote.textContent = `加载 Diff 失败：${errorMessage(err)}`;
          diffContainer.replaceChildren(failNote);
        }
      }
      diffContainer.style.display = isHidden ? "block" : "none";
      toggleDiffBtn.textContent = isHidden ? "收起产物 Diff" : "查看产物 Diff";
    });
    parts.push(toggleDiffBtn);

    const canApply =
      payload.workspace?.mode === "worktree" &&
      !payload.applied &&
      options.applyWorkspace &&
      payload.child_thread_id;
    if (canApply) {
      const applyBtn = document.createElement("button");
      applyBtn.type = "button";
      applyBtn.className = "harness-mix-collab-apply hmc-btn hmc-btn-green";
      applyBtn.textContent = "✓ 合并改动到主项目";
      applyBtn.title = "将该子任务的独立隔离分支改动应用到主工作区";
      applyBtn.addEventListener("click", async (clickEvent) => {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
        applyBtn.disabled = true;
        applyBtn.textContent = "合并中…";
        errorSlot.hidden = true;
        try {
          await options.applyWorkspace!(payload.child_thread_id!, payload.digest);
          applyBtn.textContent = "✓ 已应用";
          applyBtn.classList.remove("hmc-btn-green");
          payload.applied = true;
        } catch (err) {
          applyBtn.disabled = false;
          applyBtn.textContent = "合并失败（重试）";
          errorSlot.hidden = false;
          errorSlot.textContent = `合并失败：${errorMessage(err)}`;
        }
      });
      parts.push(applyBtn);
    }
    parts.push(diffContainer);
    return parts;
  };

  const enhanceCard = (card: HTMLElement, payload: CollabCardPayload) => {
    if (alreadyEnhanced.has(card)) return;
    alreadyEnhanced.add(card);

    const strip = document.createElement("div");
    strip.className = "harness-mix-collab-actions";

    const agent = payload.agent_type || "agent";
    const agentPill = document.createElement("span");
    agentPill.className = "hmc-agent-pill";
    const agentName = document.createElement("span");
    agentName.textContent = agent;
    agentPill.append(collaborationIcon(agent, agent, 16), agentName);
    strip.append(agentPill);

    const statusKey = payload.display_status || payload.status || "";
    const meta = STATUS_META[statusKey];
    if (meta) {
      const pill = document.createElement("span");
      pill.className = "hmc-status-pill";
      pill.style.setProperty("--hmc-tone", meta.color);
      pill.textContent = meta.label;
      strip.append(pill);
    }

    const branch = payload.workspace?.branch || payload.branch;
    if (branch) {
      const branchPill = document.createElement("span");
      branchPill.className = "hmc-branch-pill";
      branchPill.textContent = branch;
      strip.append(branchPill);
    }

    const errorSlot = document.createElement("div");
    errorSlot.className = "hmc-error-note";
    errorSlot.hidden = true;

    const resumeControl = buildResumeControl(payload);
    if (resumeControl) strip.append(resumeControl);

    const jumpControl = buildJumpControl(payload, agent);
    if (jumpControl) strip.append(jumpControl);

    strip.append(...buildWorkspaceControls(payload, errorSlot), errorSlot);
    card.append(strip);
  };

  const scan = () => {
    if (disposed) return;
    const candidates = document.querySelectorAll<HTMLElement>(
      '[data-local-conversation-item-target-ids], [data-turn-key], [data-testid*="tool"], .prose, pre',
    );
    for (const card of candidates) {
      if (alreadyEnhanced.has(card)) continue;
      const payload = parseCollabPayload(card.textContent || "");
      if (payload) {
        enhanceCard(card, payload);
      }
    }
  };

  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleScan = () => {
    if (scanTimer || disposed) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, 150);
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true,
  });
  scan();

  return {
    scan,
    dispose() {
      disposed = true;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      observer.disconnect();
      style?.remove();
      document.querySelectorAll(".harness-mix-collab-actions").forEach((node) => node.remove());
    },
  };
}
