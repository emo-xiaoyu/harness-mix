import type { JSX } from "preact";
import { BrandIcon, resolveModelFamilyId } from "../BrandIcon.js";
import { DelegationHubOrb, type HubOrbState } from "./DelegationHubOrb.js";
import type { DelegationBatch, DelegationMode, DelegationRun } from "./types.js";

const MODE_LABELS: Record<DelegationMode, string> = {
  parallel: "并行探索",
  pipeline: "串行流水线",
  dag: "分阶段汇聚 · DAG",
  loop: "迭代审查闭环",
};

function formatClock(ts?: number | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function statusChip(run: DelegationRun): JSX.Element {
  if (run.status === "running") return <span class="hm-chip hm-chip--sky">◌ 执行中</span>;
  if (run.status === "completed") return <span class="hm-chip hm-chip--success">✓ 已完成</span>;
  if (run.status === "failed") return <span class="hm-chip hm-chip--danger">✕ 失败</span>;
  if (run.status === "cancelled" || run.status === "skipped" || run.status === "interrupted") {
    return <span class="hm-chip hm-chip--warn">{run.status === "skipped" ? "已跳过" : "已中断"}</span>;
  }
  return <span class="hm-chip hm-chip--neutral">◷ 排队中</span>;
}

function summaryLine(run: DelegationRun): string {
  if (run.status === "queued") {
    return run.dependsOnStepNumbers.length
      ? `等待前置步骤 #${run.dependsOnStepNumbers.join(", #")} 完成后启动`
      : "排队准备启动…";
  }
  if (run.error) return run.error;
  const steps = run.trace?.steps || [];
  if (run.status === "running") {
    const active = [...steps].reverse().find(s => s.state === "running") ?? steps[steps.length - 1];
    if (active) return `正在执行 ${active.summary || active.title} · 已执行 ${steps.length} 步工具`;
    return "正在思考与分析上下文…";
  }
  const text = (run.result || run.trace?.conclusion || "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 140);
  if (steps.length) return `已完成 ${steps.length} 步工具调用`;
  return "执行已结束";
}

function DelegatedAgentCard({
  run,
  selected,
  onOpenDetail,
}: {
  run: DelegationRun;
  selected: boolean;
  onOpenDetail: (run: DelegationRun) => void;
}): JSX.Element {
  const isRunning = run.status === "running";
  const modelFamily = run.modelLabel ? resolveModelFamilyId(run.modelLabel) : null;
  const followUpCount = Math.max(0, (run.trace?.turns?.length ?? 1) - 1);

  return (
    <div
      role="button"
      tabIndex={0}
      class="hm-del-card"
      data-selected={selected ? "true" : "false"}
      onClick={() => onOpenDetail(run)}
      onKeyDown={ev => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          onOpenDetail(run);
        }
      }}
    >
      {isRunning ? (
        <div class="hm-del-laser-track" aria-hidden="true">
          <span class="hm-del-laser-beam" />
        </div>
      ) : null}

      <div class="hm-del-card-body">
        <div class="hm-del-card-top">
          <div class="hm-del-card-badges">
            <span class={`hm-chip hm-mono ${isRunning ? "hm-chip--sky" : run.status === "completed" ? "hm-chip--success" : "hm-chip--neutral"}`}>
              #{run.stepNumber}
            </span>
            {run.dependsOnStepNumbers.length > 0 ? (
              <span class="hm-chip hm-chip--accent hm-mono">← #{run.dependsOnStepNumbers.join(", #")}</span>
            ) : null}
            {run.loopRound ? (
              <span class="hm-chip hm-chip--accent">
                第 {run.loopRound}/{run.loopMaxRounds ?? 3} 轮 · {run.loopRole === "critic" ? "审查者" : "执行者"}
              </span>
            ) : null}
            {run.loopVerdict ? (
              <span class={`hm-chip ${run.loopVerdict === "pass" ? "hm-chip--success" : "hm-chip--warn"}`}>
                {run.loopVerdict === "pass" ? "✓ PASS" : "↻ REVISE"}
              </span>
            ) : null}
          </div>
          {statusChip(run)}
        </div>

        <div class="hm-del-card-brand">
          <BrandIcon group="harnesses" id={run.agentId} size={16} boxed />
          <span class="hm-del-agent-name">{run.roleLabel}</span>
          {run.modelLabel ? (
            <span class="hm-del-model-pill">
              {modelFamily ? <BrandIcon group="models" id={modelFamily} size={12} /> : null}
              <span>{run.modelLabel}</span>
            </span>
          ) : null}
          {run.capability === "readOnly" ? <span class="hm-chip hm-chip--sky">只读</span> : null}
          {followUpCount > 0 ? <span class="hm-chip hm-chip--accent">+{followUpCount} 追问</span> : null}
        </div>

        <p class="hm-del-prompt">{run.prompt}</p>

        <div class="hm-del-footer">
          <span class="hm-del-summary" data-running={isRunning ? "true" : "false"}>{summaryLine(run)}</span>
          <span class="hm-del-cta">{selected ? "正在检视" : "查看执行过程 →"}</span>
        </div>
      </div>
    </div>
  );
}

export interface InlineDelegationGroupProps {
  batch: DelegationBatch;
  selectedRunId: string | null;
  onOpenDetail: (run: DelegationRun) => void;
}

export function InlineDelegationGroup({
  batch,
  selectedRunId,
  onOpenDetail,
}: InlineDelegationGroupProps): JSX.Element {
  const runs = batch.runs || [];
  const anyRunning = runs.some(r => r.status === "running");
  const anyFailed = !anyRunning && runs.some(r => r.status === "failed");
  const anyWarning = !anyRunning && !anyFailed && runs.some(r => ["cancelled", "interrupted"].includes(r.status));
  const hubState: HubOrbState = anyRunning ? "running" : anyFailed ? "failed" : anyWarning ? "warning" : "completed";

  // Group runs by stageIndex so parallel stages render side-by-side and DAG/pipeline stages flow vertically
  const stageMap = new Map<number, DelegationRun[]>();
  for (const run of runs) {
    const idx = Number.isFinite(run.stageIndex) ? run.stageIndex : 0;
    const list = stageMap.get(idx) ?? [];
    list.push(run);
    stageMap.set(idx, list);
  }
  const stages = [...stageMap.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
  const handles = runs.map(r => `@${r.agentId}`).join(" · ");

  return (
    <section class="hm-del-wrap" data-batch-id={batch.batchId}>
      <div class="hm-del-header">
        <span class="hm-del-title">内联委派</span>
        <span class="hm-del-handles">{handles}</span>
        <span class="hm-chip hm-chip--accent">{runs.length} 个引擎 · {MODE_LABELS[batch.mode] ?? batch.mode}</span>
        {batch.selectionSource === "explicit" ? <span class="hm-chip hm-chip--success">显式拓扑</span> : null}
      </div>

      {batch.rationale ? (
        <div class="hm-del-rationale">
          <span class="hm-del-rationale-tag">编排说明</span>
          <span>{batch.rationale}</span>
        </div>
      ) : null}

      <div class="hm-del-flow">
        <div class="hm-del-hub-col">
          <div class="hm-del-hub-box">
            <DelegationHubOrb state={hubState} size={52} />
            <span class="hm-del-hub-label">主会话</span>
            <span class="hm-del-hub-time">{formatClock(batch.createdAt)}</span>
          </div>
          <div class="hm-del-trunk" aria-hidden="true">
            <div class="hm-del-trunk-line" data-running={anyRunning ? "true" : "false"}>
              {anyRunning ? <span class="hm-del-laser-beam" style={{ position: "static", display: "block", height: "100%" }} /> : null}
            </div>
            <span class="hm-del-dot" data-running={anyRunning ? "true" : "false"} />
          </div>
        </div>

        <div class="hm-del-stack">
          <svg class="hm-del-fiber-svg" preserveAspectRatio="none" viewBox="0 0 22 200" aria-hidden="true">
            <path
              d="M 0 100 V 34 Q 0 24 10 24 H 22"
              fill="none"
              stroke={anyRunning ? "var(--hm-fiber-run)" : "var(--hm-fiber-done)"}
              stroke-width="1.75"
              stroke-linecap="round"
            />
            <path
              d="M 0 100 H 22"
              fill="none"
              stroke={anyRunning ? "var(--hm-fiber-run)" : "var(--hm-fiber-done)"}
              stroke-width="1.6"
              stroke-linecap="round"
            />
            {stages.length > 1 || runs.length > 2 ? (
              <path
                d="M 0 100 V 166 Q 0 176 10 176 H 22"
                fill="none"
                stroke="var(--hm-fiber-idle)"
                stroke-width="1.5"
                stroke-dasharray="4 4"
                stroke-linecap="round"
              />
            ) : null}
            {anyRunning ? (
              <path
                d="M 0 100 V 34 Q 0 24 10 24 H 22"
                fill="none"
                stroke="#38bdf8"
                stroke-width="2.1"
                pathLength={100}
                class="hm-fiber-comet"
              />
            ) : null}
            <circle cx="0" cy="100" r="2.8" fill={anyRunning ? "#38bdf8" : "#10a37f"} />
          </svg>

          {stages.map((stage, sIdx) => {
            const nextStage = stages[sIdx + 1];
            const relayLabel = batch.mode === "loop"
              ? "审查复核 · VERDICT 判定"
              : stage.length > 1 && nextStage?.length === 1
                ? "并行汇聚移交（Fan-In）"
                : "阶段上下文移交（Relay）";
            return (
              <div key={`stage-${sIdx}`}>
                <div class={stage.length > 1 ? "hm-del-stage-grid" : undefined} style={stage.length === 1 ? { display: "flex", flexDirection: "column", gap: "10px" } : undefined}>
                  {stage.map(run => (
                    <DelegatedAgentCard
                      key={run.runId}
                      run={run}
                      selected={selectedRunId === run.runId}
                      onOpenDetail={onOpenDetail}
                    />
                  ))}
                </div>
                {nextStage ? (
                  <div class="hm-del-relay">
                    <span class="hm-del-relay-pill" data-active={stage.some(r => r.status === "running") ? "true" : "false"}>
                      ↓ {relayLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
