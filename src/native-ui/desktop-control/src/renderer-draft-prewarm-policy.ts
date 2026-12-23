/**
 * WIRE PROTOCOL MODULE (see SPEC.md): the finder/installer expressions below
 * (and the helper functions they embed via .toString()) execute inside the
 * Desktop renderer/main process; their text is protocol. The polling wrapper
 * around them is host-side and freely changeable.
 */
import type { CdpClient } from "./cdp-client.js";
import {
  installDraftPrewarmPolicyBridge,
  installDraftPrewarmPolicyInRenderer,
} from "./renderer-draft-prewarm-runtime.js";

interface InspectorEvaluator {
  evaluate<T>(expression: string): Promise<T>;
}

export interface RendererDraftPrewarmPolicyStatus {
  state: "ready";
  reason: "owned-request-bridge";
}

/**
 * 26.1027 moved the request manager out of the renderer's React tree
 * entirely (verified: 9.5k fibers walked, zero manager-shaped objects, both
 * landing and open-thread states). The draft prewarm policy — which wraps
 * manager handles — cannot install there. Instead the controller exposes a
 * synthetic control transport on the window built over the manager-free
 * sidecar binding pipe (page → Runtime binding → controller → Host stdio →
 * back), which the renderer adapter already accepts as a fallback channel.
 */
export interface RendererSyntheticTransportStatus {
  state: "deferred";
  reason: "synthetic-sidecar-transport";
}

export interface RendererRequestManagerCandidate<Manager = object, RequestClient = object> {
  manager: Manager;
  requestClient: RequestClient;
  hostId: unknown;
  prewarmedThreadManager: unknown;
}

export function selectRendererRequestManager<Manager, RequestClient>(
  candidates: readonly RendererRequestManagerCandidate<Manager, RequestClient>[],
  activeHostIds: readonly unknown[],
): RendererRequestManagerCandidate<Manager, RequestClient> | null {
  const unique = new Map<Manager, RendererRequestManagerCandidate<Manager, RequestClient>>();
  for (const candidate of candidates) unique.set(candidate.manager, candidate);

  const hosts = new Set(
    activeHostIds.filter((value): value is string => typeof value === "string" && value.length > 0),
  );
  if (hosts.size > 1) return null;

  const activeHostId = hosts.values().next().value as string | undefined;
  const eligible = [...unique.values()].filter(
    (candidate) => activeHostId === undefined || candidate.hostId === activeHostId,
  );
  return eligible.length === 1 ? (eligible[0] ?? null) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Desktop 26.908 stores a connection snapshot in React instead of the manager
// itself. Only unwrap a ready snapshot for the same native Host.
export function rendererRequestManagerFromHook(value: unknown): Record<string, any> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const hook = value as Record<string, any>;
  const manager = "manager" in hook ? hook.manager : hook;
  if (typeof manager !== "object" || manager === null) return null;
  if (manager !== hook && (hook.status !== "ready" || typeof hook.hostId !== "string" ||
    manager.getHostId?.() !== hook.hostId)) return null;
  if (typeof manager.requestClient?.prewarmThreadStart !== "function" ||
    typeof manager.requestClient?.sendRequest !== "function" ||
    typeof manager.requestClient?.enqueueRequest !== "function" ||
    typeof manager.prewarmedThreadManager?.discardAllPrewarmedThreads !== "function" ||
    typeof manager.sendRequest !== "function") return null;
  return manager;
}

const FIND_REQUEST_MANAGER_EXPRESSION = `(() => {
  // While a turn runs, Desktop can rebuild the composer subtree so the
  // request manager is no longer reachable from the editor's fiber chain.
  // The Desktop controller exposes the patched bridge on the window; use it
  // as a fallback so discovery keeps working while turns run.
  const exposed = window.__harnessmixRequestBridgeV1;
  const exposedCandidates =
    exposed != null && typeof exposed === 'object' &&
    typeof exposed.hostId === 'string' && exposed.hostId.length > 0 &&
    typeof exposed.manager?.sendRequest === 'function' &&
    typeof exposed.bridge?.sendRequest === 'function' &&
    typeof exposed.bridge?.prewarmThreadStart === 'function' &&
    typeof exposed.prewarmedThreadManager?.discardAllPrewarmedThreads === 'function'
      ? [{
          manager: exposed.manager,
          requestClient: exposed.bridge,
          hostId: exposed.hostId,
          prewarmedThreadManager: exposed.prewarmedThreadManager,
        }]
      : [];
  const editors = [...document.querySelectorAll(
    '[data-codex-composer], [contenteditable="true"][role="textbox"]',
  )];
  // 26.1027 keeps more than one editor mounted in common states (a thread
  // composer plus a background draft composer), so anchoring on "exactly one
  // editor" never fires. Walk EVERY editor's fiber chain and let the manager
  // Set dedupe shared ancestors; the active-host filter below disambiguates
  // when separate chains really do expose different managers.
  const editorFibers = [];
  for (const editor of editors) {
    let element = editor;
    let fiber = null;
    while (element != null && fiber == null) {
      const key = Object.getOwnPropertyNames(element).find((name) =>
        name.startsWith('__reactFiber$'),
      );
      if (key != null) fiber = element[key];
      element = element.parentElement;
    }
    if (fiber != null) editorFibers.push(fiber);
  }
  const managers = new Set();
  const activeHostIds = new Set();
  for (const rootFiber of editorFibers) {
    let fiber = rootFiber;
    for (let depth = 0; fiber != null && depth < 200; depth += 1, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props != null && typeof props === 'object') {
        for (const name of ['executionTargetHostId', 'permissionsHostId']) {
          const value = props[name];
          if (typeof value === 'string' && value.length > 0) activeHostIds.add(value);
        }
      }
      let hook = fiber.memoizedState;
      for (let index = 0; hook != null && index < 120; index += 1, hook = hook.next) {
        const value = (${rendererRequestManagerFromHook.toString()})(hook.memoizedState);
        if (value != null) {
          managers.add(value);
        }
      }
    }
  }
  const pool = managers.size > 0
    ? [...managers].map((manager) => {
        const requestClient =
          typeof manager.requestClient?.sendRequest === 'function' &&
          typeof manager.requestClient?.prewarmThreadStart === 'function' &&
          typeof manager.requestClient?.enqueueRequest === 'function'
            ? manager.requestClient
            : manager;
        return {
          manager,
          requestClient,
          hostId: manager?.getHostId?.() ?? requestClient?.hostId ?? null,
          prewarmedThreadManager: manager?.prewarmedThreadManager ?? null,
        };
      })
    : exposedCandidates;
  const selected = (${selectRendererRequestManager.toString()})(pool, [...activeHostIds]);
  return {
    candidateCount: selected == null ? pool.length : 1,
    hostId: selected?.hostId ?? null,
    manager: selected?.manager ?? null,
    requestClient: selected?.requestClient ?? null,
    prewarmedThreadManager: selected?.prewarmedThreadManager ?? null,
  };
})()`;

const INSTALL_RENDERER_POLICY_FUNCTION = `function(requestClient, hostId, prewarmedThreadManager) {
  return (${installDraftPrewarmPolicyBridge.toString()})(
    this,
    requestClient,
    hostId,
    window,
    prewarmedThreadManager,
  );
}`;
const REQUEST_MANAGER_WAIT_TIMEOUT_MS = 60_000;
const HYDRATED_MANAGER_GRACE_MS = 1_500;
const REQUEST_MANAGER_POLL_INTERVAL_MS = 25;

function directRendererInstaller(): string {
  return `(async () => {
    const selected = ${FIND_REQUEST_MANAGER_EXPRESSION};
    if (
      selected.candidateCount !== 1 ||
      typeof selected.hostId !== 'string' ||
      selected.hostId.length === 0 ||
      selected.manager == null ||
      selected.requestClient == null
    ) {
      if (window.__harnessmixSidecarRequestV1?.__synthetic === true) {
        throw new Error('Renderer request manager is ambiguous (synthetic-active)');
      }
      const hydrated = typeof document !== 'undefined' && document.querySelector('[data-codex-composer-root]') !== null;
      throw new Error(hydrated ? 'Renderer request manager is ambiguous (hydrated)' : 'Renderer request manager is ambiguous');
    }
    if (selected.prewarmedThreadManager == null) {
      throw new Error('Renderer prewarmed Thread manager is unavailable');
    }
    return (${installDraftPrewarmPolicyBridge.toString()})(
      selected.manager,
      selected.requestClient,
      selected.hostId,
      window,
      selected.prewarmedThreadManager,
    );
  })()`;
}

function mainProcessInstaller(rendererWebContentsId: number): string {
  return `async function () {
    const mainModule = process.mainModule;
    const electron = mainModule != null && typeof mainModule.require === 'function'
      ? mainModule.require('electron')
      : process.getBuiltinModule('module').createRequire(process.execPath)('electron');
    const contents = electron.webContents.fromId(${rendererWebContentsId});
    return (${installDraftPrewarmPolicyInRenderer.toString()})(
      contents,
      ${JSON.stringify(FIND_REQUEST_MANAGER_EXPRESSION)},
      ${JSON.stringify(INSTALL_RENDERER_POLICY_FUNCTION)}
    );
  }`;
}

async function waitForDraftPrewarmPolicy(
  evaluate: (expression: string) => Promise<unknown>,
  expression: string,
): Promise<RendererDraftPrewarmPolicyStatus> {
  let deadline = Date.now() + REQUEST_MANAGER_WAIT_TIMEOUT_MS;
  let hydratedDeadlineApplied = false;
  while (true) {
    try {
      const value = await evaluate(expression);
      if (!isRecord(value) || value.state !== "ready" || value.reason !== "owned-request-bridge") {
        throw new Error("Renderer draft prewarm policy returned an invalid status");
      }
      return value as unknown as RendererDraftPrewarmPolicyStatus;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("(synthetic-active)")) throw error;
      if (!hydratedDeadlineApplied && message.includes("(hydrated)")) {
        hydratedDeadlineApplied = true;
        deadline = Math.min(deadline, Date.now() + HYDRATED_MANAGER_GRACE_MS);
      }
      const remaining = deadline - Date.now();
      if (!message.includes("Renderer request manager is ambiguous") || remaining <= 0) throw error;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(REQUEST_MANAGER_POLL_INTERVAL_MS, remaining));
      });
    }
  }
}

export function installRendererDraftPrewarmPolicyDirect(
  renderer: Pick<CdpClient, "evaluate"> | InspectorEvaluator,
): Promise<RendererDraftPrewarmPolicyStatus> {
  return waitForDraftPrewarmPolicy(
    (expression) => renderer.evaluate<unknown>(expression),
    directRendererInstaller(),
  );
}

export async function installRendererDraftPrewarmPolicy(
  inspector: Pick<CdpClient, "evaluate"> | InspectorEvaluator,
  rendererWebContentsId: number,
): Promise<RendererDraftPrewarmPolicyStatus> {
  if (!Number.isInteger(rendererWebContentsId) || rendererWebContentsId <= 0) {
    throw new Error("Renderer webContents ID must be a positive integer");
  }
  const installer = mainProcessInstaller(rendererWebContentsId);
  return waitForDraftPrewarmPolicy(
    (expression) => inspector.evaluate<unknown>(expression),
    `(${installer})()`,
  );
}

/** Failures that mean "no request manager exists to wrap" (26.1027+). */
export function isManagerUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("Renderer request manager is ambiguous") ||
    message.includes("Renderer prewarmed Thread manager is unavailable") ||
    message.includes("Owned Renderer is unavailable")
  );
}

const SYNTHETIC_TRANSPORT_EXPRESSION = `(() => {
  if (typeof window.__harnessmixSidecarSendV1 !== 'function') {
    throw new Error('sidecar binding is unavailable');
  }
  if (
    window.__harnessmixSidecarRequestV1?.__synthetic === true &&
    typeof window.__harnessmixSidecarReceiveV1 === 'function' &&
    window.__harnessmixDraftPrewarmPolicyV1?.state === 'ready'
  ) {
    return { state: 'deferred', reason: 'synthetic-sidecar-transport' };
  }
  const pending = new Map();
  let seq = Date.now() % 1_000_000_000;
  const receive = (frameText) => {
    let frame = null;
    try { frame = JSON.parse(frameText); } catch { return; }
    if (frame == null || typeof frame !== 'object') return;
    if (frame.harnessmixSidecarFailure) {
      const error = new Error(
        typeof frame.harnessmixSidecarFailure === 'string'
          ? frame.harnessmixSidecarFailure
          : (typeof frame.message === 'string' ? frame.message : 'sidecar transport failed'),
      );
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(error);
      }
      pending.clear();
      return;
    }
    if (frame.id == null) return;
    const entry = pending.get(frame.id);
    if (entry == null) return;
    pending.delete(frame.id);
    clearTimeout(entry.timer);
    if (frame.error) entry.reject(new Error(frame.error.message ?? 'sidecar request failed'));
    else entry.resolve(frame.result);
  };
  window.__harnessmixSidecarRequestV1 = {
    __synthetic: true,
    hostId: 'local',
    send(method, params) {
      return new Promise((resolve, reject) => {
        if (typeof method !== 'string' || !method.startsWith('harnessmix/')) {
          reject(new Error('synthetic sidecar transport carries harnessmix/* requests only'));
          return;
        }
        const id = (seq += 1);
        const timer = setTimeout(() => {
          if (pending.delete(id)) reject(new Error('sidecar control request timed out: ' + method));
        }, 20_000);
        pending.set(id, { resolve, reject, timer });
        try {
          window.__harnessmixSidecarSendV1(JSON.stringify({ id, method, params: params ?? {} }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
  };
  window.__harnessmixSidecarReceiveV1 = receive;
  // The renderer bundle gates its binding install in sidecar mode on a ready
  // draft prewarm policy plus the harnessmix:draft-prewarm-policy-changed
  // event; provide a minimal policy riding the synthetic transport so the
  // gate opens on manager-less Desktop builds (26.1027+).
  let selectedCarrier = null;
  window.__harnessmixDraftPrewarmPolicyV1 = {
    state: 'ready',
    hostId: 'local',
    select(carrier) { selectedCarrier = carrier ?? null; return true; },
    clear() { selectedCarrier = null; },
  };
  window.dispatchEvent(new CustomEvent('harnessmix:draft-prewarm-policy-changed'));
  const buffered = window.__harnessmixPendingSidecarFramesV1;
  if (Array.isArray(buffered)) {
    for (const frame of buffered.splice(0, buffered.length)) receive(frame);
  }
  return { state: 'deferred', reason: 'synthetic-sidecar-transport' };
})()`;

/**
 * Manager-free control transport: rides the sidecar binding pipe that the
 * controller registers before bundle injection, so it works on Desktop
 * builds where no request manager is reachable from the renderer at all.
 */
export function installSyntheticSidecarTransport(
  renderer: { evaluate<T = unknown>(expression: string): Promise<T> },
): Promise<RendererDraftPrewarmPolicyStatus> {
  return renderer.evaluate<RendererDraftPrewarmPolicyStatus>(SYNTHETIC_TRANSPORT_EXPRESSION);
}
