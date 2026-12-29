import { render } from "preact";
import tokensCss from "../tokens.css";
import { DelegationDetailDrawer } from "./DelegationDetailDrawer.js";
import { InlineDelegationGroup } from "./InlineDelegationGroup.js";
import type { DelegationBatch, DelegationInspectionResult, DelegationRun } from "./types.js";

const INLINE_HOST_ATTR = "data-harnessmix-delegation-inline";
const DRAWER_HOST_ATTR = "data-harnessmix-delegation-drawer";

export interface ActiveDelegationSlot {
  threadId: string;
  anchor: Element;
}

export interface InstallDelegationSurfaceOptions {
  activeThread: () => ActiveDelegationSlot | null;
  inspectDelegations: (threadId: string) => Promise<DelegationInspectionResult | null>;
  followUpDelegation?: (input: { threadId: string; runId: string; prompt: string }) => Promise<unknown>;
  controlDelegation?: (input: { threadId: string; runId: string; action: "stop" | "retry" | "skip" }) => Promise<unknown>;
  openThread?: (threadId: string) => Promise<unknown> | unknown;
  rootDocument?: Document;
}

export interface DelegationSurfaceHandle {
  refresh(): void;
  openRun(runId: string): void;
  closeDrawer(): void;
  dispose(): void;
}

function ensureShadowMount(doc: Document, attr: string, parent: Node, before?: Node | null): { host: HTMLElement; mount: HTMLElement } {
  let host = doc.querySelector(`[${attr}="1"]`) as HTMLElement | null;
  if (!host) {
    host = doc.createElement("div");
    host.setAttribute(attr, "1");
    host.style.colorScheme = "inherit";
    const shadow = host.attachShadow({ mode: "open" });
    const style = doc.createElement("style");
    style.textContent = tokensCss;
    const mount = doc.createElement("div");
    shadow.append(style, mount);
  }
  if (host.parentNode !== parent) {
    if (before && before.parentNode === parent) parent.insertBefore(host, before);
    else parent.appendChild(host);
  }
  const mount = host.shadowRoot!.querySelector("div") as HTMLElement;
  return { host, mount };
}

function normalizeResult(raw: unknown): DelegationInspectionResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<DelegationInspectionResult>;
  const batches = Array.isArray(r.batches) ? r.batches : [];
  const standalone = Array.isArray(r.standalone) ? r.standalone : [];
  return { threadId: typeof r.threadId === "string" ? r.threadId : null, batches, standalone };
}

function buildRenderBatches(data: DelegationInspectionResult | null): DelegationBatch[] {
  if (!data) return [];
  const out = [...data.batches];
  if (data.standalone.length > 0) {
    out.push({
      batchId: `standalone-${data.threadId || "local"}`,
      owner: data.threadId || "",
      mode: data.standalone.length > 1 ? "parallel" : "pipeline",
      summary: `${data.standalone.length} 个内联委派任务`,
      status: data.standalone.some(r => r.status === "running") ? "running" : "completed",
      stageCount: 1,
      createdAt: data.standalone[0]?.startedAt ?? Date.now(),
      updatedAt: Date.now(),
      runs: data.standalone.map((r, i) => ({ ...r, stepNumber: i + 1, stageIndex: 0 })),
    });
  }
  return out;
}

/**
 * Mounts the Preact Inline Delegation Flow (Hub Orb + Precision Fiber + flat
 * clickable cards) above the active thread composer and manages the fixed
 * right-side Execution Detail Drawer inside isolated Shadow DOM roots.
 */
export function installDelegationSurface(options: InstallDelegationSurfaceOptions): DelegationSurfaceHandle {
  const doc = options.rootDocument ?? document;
  let disposed = false;
  let currentThreadId: string | null = null;
  let latestData: DelegationInspectionResult | null = null;
  let selectedRunId: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;

  const findRun = (runId: string | null): DelegationRun | null => {
    if (!runId || !latestData) return null;
    for (const batch of buildRenderBatches(latestData)) {
      const hit = batch.runs.find(r => r.runId === runId);
      if (hit) return hit;
    }
    return null;
  };

  const safeActiveThread = (): ActiveDelegationSlot | null => {
    try {
      return options.activeThread();
    } catch {
      return null;
    }
  };

  const paint = (): void => {
    if (disposed) return;
    const slot = safeActiveThread();
    const batches = buildRenderBatches(latestData);

    // Inline flow mount inside active conversation container
    if (slot && batches.length > 0 && slot.anchor.parentElement) {
      const { mount } = ensureShadowMount(doc, INLINE_HOST_ATTR, slot.anchor.parentElement, slot.anchor);
      render(
        <div>
          {batches.map(batch => (
            <InlineDelegationGroup
              key={batch.batchId}
              batch={batch}
              selectedRunId={selectedRunId}
              onOpenDetail={run => {
                selectedRunId = selectedRunId === run.runId ? null : run.runId;
                paint();
                if (selectedRunId) schedulePoll(400);
              }}
            />
          ))}
        </div>,
        mount,
      );
    } else {
      const existing = doc.querySelector(`[${INLINE_HOST_ATTR}="1"]`);
      if (existing) existing.remove();
    }

    // Right Execution Detail Drawer mount on document.body
    const activeRun = findRun(selectedRunId);
    if (activeRun && currentThreadId && doc.body) {
      const threadId = currentThreadId;
      const { mount } = ensureShadowMount(doc, DRAWER_HOST_ATTR, doc.body);
      render(
        <DelegationDetailDrawer
          run={activeRun}
          onClose={() => {
            selectedRunId = null;
            paint();
          }}
          onOpenThread={options.openThread ? tid => { void options.openThread?.(tid); } : undefined}
          onFollowUp={options.followUpDelegation
            ? async (runId, prompt) => {
              await options.followUpDelegation!({ threadId, runId, prompt });
              await pollNow();
            }
            : undefined}
          onControl={options.controlDelegation
            ? async (runId, action) => {
              await options.controlDelegation!({ threadId, runId, action });
              await pollNow();
            }
            : undefined}
        />,
        mount,
      );
    } else {
      const existingDrawer = doc.querySelector(`[${DRAWER_HOST_ATTR}="1"]`);
      if (existingDrawer) existingDrawer.remove();
    }
  };

  const schedulePoll = (delayMs: number): void => {
    if (disposed) return;
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void pollNow();
    }, delayMs);
  };

  const pollNow = async (): Promise<void> => {
    if (disposed || inFlight) return;
    const slot = safeActiveThread();
    if (!slot?.threadId) {
      if (currentThreadId !== null) {
        currentThreadId = null;
        latestData = null;
        selectedRunId = null;
        paint();
      }
      schedulePoll(2500);
      return;
    }

    if (slot.threadId !== currentThreadId) {
      currentThreadId = slot.threadId;
      latestData = null;
      selectedRunId = null;
      paint();
    }

    inFlight = true;
    try {
      const raw = await options.inspectDelegations(slot.threadId);
      if (disposed || currentThreadId !== slot.threadId) return;
      latestData = normalizeResult(raw);
      paint();
    } catch {
      // Keep polling gently; non-owned official Codex threads return empty benignly
    } finally {
      inFlight = false;
    }

    const batches = buildRenderBatches(latestData);
    const hasRunning = batches.some(b => b.runs.some(r => r.status === "running" || r.status === "queued"));
    schedulePoll(hasRunning ? 1200 : selectedRunId ? 2000 : 3500);
  };

  schedulePoll(800);

  return {
    refresh() { void pollNow(); },
    openRun(runId: string) {
      selectedRunId = runId;
      paint();
      void pollNow();
    },
    closeDrawer() {
      selectedRunId = null;
      paint();
    },
    dispose() {
      disposed = true;
      if (pollTimer) clearTimeout(pollTimer);
      doc.querySelector(`[${INLINE_HOST_ATTR}="1"]`)?.remove();
      doc.querySelector(`[${DRAWER_HOST_ATTR}="1"]`)?.remove();
    },
  };
}
