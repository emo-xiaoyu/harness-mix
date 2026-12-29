import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { BrandIcon, resolveModelFamilyId } from "../BrandIcon.js";
import type { DelegationRun, DelegationToolStep, DelegationTurnTrace } from "./types.js";

function formatDuration(ms: number): string {
  if (!ms || ms < 1000) return "<1s";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

function formatTokens(n?: number | null): string {
  if (!n || n <= 0) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function kindClass(kind: DelegationToolStep["acpKind"]): string {
  if (kind === "read" || kind === "search" || kind === "edit" || kind === "execute" || kind === "fetch") {
    return `hm-step-kind hm-step-kind--${kind}`;
  }
  return "hm-step-kind hm-step-kind--other";
}

function TurnTraceSection({
  turn,
  turnIndex,
  expandedSteps,
  onToggleStep,
}: {
  turn: DelegationTurnTrace;
  turnIndex: number;
  expandedSteps: Record<string, boolean>;
  onToggleStep: (id: string) => void;
}): JSX.Element {
  const [thoughtOpen, setThoughtOpen] = useState(turnIndex === 0 && turn.status !== "completed");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {turnIndex > 0 && turn.prompt ? (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <div
            style={{
              maxWidth: "88%",
              padding: "8px 12px",
              borderRadius: "10px",
              background: "var(--hm-accent-soft)",
              border: "1px solid var(--hm-accent-border)",
              fontSize: "12.5px",
              color: "var(--hm-text)",
              whiteSpace: "pre-wrap",
            }}
          >
            {turn.prompt}
          </div>
        </div>
      ) : null}

      {turn.thought ? (
        <div class="hm-panel">
          <button type="button" class="hm-panel-head" onClick={() => setThoughtOpen(v => !v)}>
            <span style={{ fontWeight: 600, color: "var(--hm-text)" }}>✦ 思考过程（Thought Stream）</span>
            <span style={{ color: "var(--hm-subtle)" }}>{thoughtOpen ? "收起 ▲" : "展开 ▼"}</span>
          </button>
          {thoughtOpen ? <div class="hm-panel-body">{turn.thought}</div> : null}
        </div>
      ) : null}

      {turn.steps.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "var(--hm-subtle)" }}>
            <span>工具执行轨迹（{turn.steps.length} 步）</span>
            <span class="hm-mono">点击展开</span>
          </div>
          {turn.steps.map(step => {
            const open = Boolean(expandedSteps[step.id]);
            const loc = step.locations?.[0];
            return (
              <div key={step.id} class="hm-panel">
                <button type="button" class="hm-panel-head" onClick={() => onToggleStep(step.id)}>
                  <span style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, flex: 1 }}>
                    <span class={kindClass(step.acpKind)}>{step.acpKind}</span>
                    <span style={{ fontWeight: 500, color: "var(--hm-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {step.summary || step.title}
                    </span>
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0, color: "var(--hm-subtle)" }}>
                    {step.state === "running" ? <span style={{ color: "var(--hm-sky)" }}>运行中</span> : null}
                    {step.state === "error" ? <span style={{ color: "var(--hm-danger)" }}>失败</span> : null}
                    <span>{open ? "▾" : "▸"}</span>
                  </span>
                </button>
                {open ? (
                  <div class="hm-panel-body">
                    {loc ? (
                      <div class="hm-mono" style={{ color: "var(--hm-accent)", marginBottom: "6px", fontSize: "11.5px" }}>
                        {loc.path}{loc.line ? `#L${loc.line}` : ""}
                      </div>
                    ) : null}
                    {step.input ? <div style={{ marginBottom: step.output ? "6px" : 0 }}>输入：{step.input}</div> : null}
                    {step.output ? <div>输出：{step.output}</div> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {turn.fileChanges.length > 0 ? (
        <div class="hm-panel" style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: "5px" }}>
          <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--hm-text)" }}>
            涉及文件变更（{turn.fileChanges.length}）
          </div>
          {turn.fileChanges.map((fc, idx) => (
            <div key={`${fc.path}-${idx}`} style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "11.5px" }}>
              <span class="hm-mono" style={{ color: "var(--hm-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fc.path}</span>
              {fc.diffStat ? <span class="hm-chip hm-chip--success hm-mono">{fc.diffStat}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      {turn.conclusion ? (
        <div class="hm-conclusion">{turn.conclusion}</div>
      ) : null}

      {turn.error ? (
        <div class="hm-panel" style={{ borderColor: "var(--hm-danger)", padding: "9px 12px", color: "var(--hm-danger)", fontSize: "12px" }}>
          {turn.error}
        </div>
      ) : null}
    </div>
  );
}

export interface DelegationDetailDrawerProps {
  run: DelegationRun;
  onClose: () => void;
  onOpenThread?: ((threadId: string) => void) | undefined;
  onFollowUp?: ((runId: string, prompt: string) => Promise<void>) | undefined;
  onControl?: ((runId: string, action: "stop" | "retry" | "skip") => Promise<void>) | undefined;
}

export function DelegationDetailDrawer({
  run,
  onClose,
  onOpenThread,
  onFollowUp,
  onControl,
}: DelegationDetailDrawerProps): JSX.Element {
  const [instructionExpanded, setInstructionExpanded] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setInstructionExpanded(false);
    setError(null);
  }, [run.runId]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const isRunning = run.status === "running";
  const isQueued = run.status === "queued";
  const modelFamily = run.modelLabel ? resolveModelFamilyId(run.modelLabel) : null;
  const turns = run.trace?.turns?.length
    ? run.trace.turns
    : [{
      turnId: run.runId,
      status: run.status,
      prompt: run.prompt,
      thought: run.trace?.thought || "",
      steps: run.trace?.steps || [],
      fileChanges: run.trace?.fileChanges || [],
      conclusion: run.result || run.trace?.conclusion || "",
      error: run.error || null,
    }];

  const submitFollowUp = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || busy || isQueued || !onFollowUp) return;
    setBusy(true);
    setError(null);
    try {
      await onFollowUp(run.runId, text);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const triggerControl = async (action: "stop" | "retry" | "skip"): Promise<void> => {
    if (!onControl || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onControl(run.runId, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copyConclusion = async (): Promise<void> => {
    const text = run.result || run.trace?.conclusion || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  const usage = run.trace?.usage;

  return (
    <aside class="hm-drawer-host" aria-label={`${run.roleLabel} 执行过程`}>
      <header class="hm-drawer-head">
        <div class="hm-drawer-head-left">
          <BrandIcon group="harnesses" id={run.agentId} size={18} boxed />
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span class="hm-del-agent-name">{run.roleLabel}</span>
              {run.modelLabel ? (
                <span class="hm-del-model-pill">
                  {modelFamily ? <BrandIcon group="models" id={modelFamily} size={12} /> : null}
                  <span>{run.modelLabel}</span>
                </span>
              ) : null}
              {run.capability === "readOnly" ? <span class="hm-chip hm-chip--sky">只读</span> : null}
            </div>
            <div class="hm-drawer-head-meta">
              <span>内联委派执行过程</span>
              <span>·</span>
              <span class="hm-mono">{formatDuration(run.durationMs)}</span>
            </div>
          </div>
        </div>
        <div class="hm-drawer-actions">
          {run.childThreadId && onOpenThread ? (
            <button type="button" class="hm-btn" onClick={() => onOpenThread(run.childThreadId!)}>打开子线程 ↗</button>
          ) : null}
          <button type="button" class="hm-btn" onClick={onClose} title="关闭 (ESC)">✕</button>
        </div>
      </header>

      <div class="hm-drawer-scroll">
        <div class="hm-panel">
          <button type="button" class="hm-panel-head" onClick={() => setInstructionExpanded(v => !v)}>
            <span style={{ fontWeight: 600, color: "var(--hm-text)" }}>委派指令（Step #{run.stepNumber}）</span>
            <span style={{ color: "var(--hm-accent)" }}>{instructionExpanded ? "收起 ▲" : "展开 ▼"}</span>
          </button>
          <div
            class="hm-panel-body"
            style={instructionExpanded ? undefined : { maxHeight: "76px", overflow: "hidden" }}
          >
            {run.prompt}
          </div>
        </div>

        {isQueued ? (
          <div class="hm-panel" style={{ padding: "22px 16px", textAlign: "center", color: "var(--hm-muted)" }}>
            <div style={{ fontWeight: 600, color: "var(--hm-text)", marginBottom: "4px" }}>排队等待前置依赖</div>
            <div style={{ fontSize: "12px" }}>
              前置步骤 {run.dependsOnStepNumbers.length ? `#${run.dependsOnStepNumbers.join(", #")}` : ""} 完成后自动启动执行。
            </div>
          </div>
        ) : (
          turns.map((turn, idx) => (
            <TurnTraceSection
              key={turn.turnId}
              turn={turn}
              turnIndex={idx}
              expandedSteps={expandedSteps}
              onToggleStep={id => setExpandedSteps(prev => ({ ...prev, [id]: !prev[id] }))}
            />
          ))
        )}
      </div>

      <footer class="hm-drawer-foot">
        {error ? (
          <div style={{ fontSize: "11.5px", color: "var(--hm-danger)" }}>{error}</div>
        ) : null}
        {onFollowUp ? (
          <div class="hm-followup-box">
            <input
              type="text"
              class="hm-followup-input"
              value={draft}
              disabled={busy || isQueued || isRunning || !run.childThreadId}
              placeholder={
                isQueued ? "等待前置步骤完成后可追问…"
                  : isRunning ? "当前步骤执行中，完成后可直接追问…"
                    : `直接向 ${run.roleLabel} 追问或补充指令…`
              }
              onInput={ev => setDraft((ev.currentTarget as HTMLInputElement).value)}
              onKeyDown={ev => { if (ev.key === "Enter") { ev.preventDefault(); void submitFollowUp(); } }}
            />
            <button
              type="button"
              class="hm-btn hm-btn--primary"
              disabled={busy || !draft.trim() || isQueued || isRunning || !run.childThreadId}
              onClick={() => void submitFollowUp()}
            >
              追问 ↑
            </button>
          </div>
        ) : null}

        <div class="hm-drawer-telemetry">
          <span class="hm-mono">
            {usage?.tokens ? `Tokens ${formatTokens(usage.tokens)}` : run.status}
            {usage?.contextWindow ? ` / ${formatTokens(usage.contextWindow)}` : ""}
          </span>
          <div style={{ display: "flex", gap: "6px" }}>
            {run.result ? (
              <button type="button" class="hm-btn" onClick={() => void copyConclusion()}>{copied ? "已复制" : "复制结论"}</button>
            ) : null}
            {isRunning && onControl ? (
              <button type="button" class="hm-btn hm-btn--danger" disabled={busy} onClick={() => void triggerControl("stop")}>■ 停止</button>
            ) : null}
            {(run.status === "failed" || run.status === "cancelled") && onControl ? (
              <button type="button" class="hm-btn" disabled={busy} onClick={() => void triggerControl("retry")}>↻ 重试</button>
            ) : null}
          </div>
        </div>
      </footer>
    </aside>
  );
}
