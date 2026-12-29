'use strict';

// Projection boundary only. Execution, persistence and native approvals belong
// to Harness Mix HostRuntime / ProtocolCore and their adapters.

const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { prepareInput } = require('./input');
const { projectUsage } = require('./usage');
const { nativeEnvironment } = require('./config');
const { CodexAccountManager } = require('./codex-accounts');
const { projectIdForThread } = require('./codex-projects');
const {
  ALIASES,
  NATIVE_ROUTE_HARNESSES,
  externalId,
  modelRef,
  routeModel,
  decodeRoute,
} = require('./harness-meta');
const { terminal, turnStatus, projectItem } = require('./item-projector');
const { registerSystemRoutes } = require('./protocol-routes/system-routes');
const { registerAccountAndHarnessRoutes } = require('./protocol-routes/account-routes');
const { registerCollaborationRoutes } = require('./protocol-routes/collaboration-routes');
const { registerThreadRoutes } = require('./protocol-routes/thread-routes');

function ensureProtocolRoutes(proto) {
  if (!proto.routes || !proto.threadRoutes) {
    proto.routes = new Map();
    proto.threadRoutes = new Map();
    registerSystemRoutes(proto.routes, proto);
    registerAccountAndHarnessRoutes(proto.routes, proto);
    registerCollaborationRoutes(proto.routes, proto);
    registerThreadRoutes(proto.routes, proto.threadRoutes, proto);
  }
}

class NativeProtocol {
  constructor(runtime, emit, requestOfficial = null) {
    this.runtime = runtime;
    this.emit = emit;
    this.requestOfficial = requestOfficial;
    this.codexAccounts = new CodexAccountManager({
      dataDirectory: nativeEnvironment().HARNESSMIX_DATA_DIR,
      requestOfficial,
      emit,
    });
    this.approvals = new Map();
    this.pets = require('./pets').createPetMarket();
    this.published = new Map();
    this.steering = new Map();
    this.steerReceipts = new Map();
    this.queues = new Map();
    this.queueNotifications = new Map();
    this.queueStarts = new Set();
    this.closed = false;
    this.inspecting = new Map();
    this.turnDiffs = new Map();

    // Domain route dispatch tables
    ensureProtocolRoutes(this);

    this.unsubscribe = runtime.core.subscribe(({ event, projected }) => this.onCore(event, projected));
    this.unsubscribeRuntime = runtime.subscribe(event => {
      if (event?.type === 'thread-created' && event.thread) {
        this.emit({ method: 'thread/started', params: { thread: this.projectThread(event.thread) } });
      }
      if (event?.type === 'thread-persisted' && event.thread) {
        this.emit({ method: 'thread/started', params: { thread: this.projectThread(event.thread) } });
      }
      if (event?.type === 'thread-updated' && event.thread) {
        this.emit({ method: 'thread/name/updated', params: { threadId: event.thread.id, threadName: event.thread.title } });
      }
    });
  }

  announcePersistedThreads() {
    for (const thread of this.runtime.threads) {
      if (thread.ephemeral || thread.archived) continue;
      this.emit({ method: 'thread/started', params: { thread: this.projectThread(thread, false) } });
    }
  }

  getQueue(threadId) {
    if (!this.queues.has(threadId)) this.queues.set(threadId, []);
    return this.queues.get(threadId);
  }

  emitQueueChanged(threadId) {
    if (this.closed || this.queueNotifications.has(threadId)) return;
    const timer = setTimeout(() => {
      this.queueNotifications.delete(threadId);
      this.emit({ method: 'thread/queue/changed', params: { threadId } });
    }, 0);
    timer.unref?.();
    this.queueNotifications.set(threadId, timer);
  }

  thread(id) {
    if (!id) return undefined;
    return this.runtime.threads.some(t => t.id === id) ? this.runtime.getThread(id) : undefined;
  }

  owns(id) {
    return Boolean(this.thread(id));
  }

  turn(turn) {
    const startedAt = turn.startedAt ?? turn.createdAt ?? null;
    const completedAt = turn.completedAt ?? null;
    return {
      id: turn.id,
      status: turnStatus(turn.status),
      error: turn.error ? { message: String(turn.error), codexErrorInfo: turn.codexErrorInfo ?? null, additionalDetails: null } : null,
      startedAt: startedAt != null ? Math.floor(startedAt / 1000) : null,
      completedAt: completedAt != null ? Math.floor(completedAt / 1000) : null,
      durationMs: startedAt != null && completedAt != null ? Math.max(0, completedAt - startedAt) : null,
      items: this.runtime.core.getItemsForTurn(turn.id).map(projectItem).filter(Boolean),
    };
  }

  threadRouteModel(thread) {
    const ext = externalId(thread.harnessId);
    if (NATIVE_ROUTE_HARNESSES.has(ext)) return `harnessmix/${ext}-native`;
    const catalogModels = this.runtime.catalogs?.get(thread.harnessId)?.models ?? [];
    const source = thread.model ?? thread.options?.model
      ?? catalogModels.find(m => m && m.isDefault === true)
      ?? catalogModels[0];
    const route = { harnessId: ext };
    if (source && source.id) route.model = modelRef(source);
    return `harnessmix/plugin-v1@${Buffer.from(JSON.stringify(route)).toString('hex')}`;
  }

  projectThread(thread, includeTurns = true) {
    const updatedAt = Math.floor((thread.updatedAt || thread.createdAt) / 1000);
    return {
      id: thread.id,
      preview: thread.messages?.find(m => m.role === 'user')?.text || thread.preview || thread.title,
      ephemeral: thread.ephemeral === true,
      modelProvider: 'harnessmix',
      model: this.threadRouteModel(thread),
      reasoningEffort: null,
      section: thread.section ?? null,
      sectionEnteredAt: thread.sectionEnteredAt ?? null,
      projectId: projectIdForThread(thread),
      createdAt: Math.floor(thread.createdAt / 1000),
      updatedAt,
      recencyAt: updatedAt,
      status: { type: thread.status === 'working' ? 'active' : 'idle', ...(thread.status === 'working' ? { activeFlags: [] } : {}) },
      path: null,
      cwd: thread.cwd,
      cliVersion: 'harnessmix',
      source: thread.parentThreadId ? 'subAgentThreadSpawn' : 'vscode',
      threadSource: null,
      name: thread.title || null,
      agentNickname: thread.parentThreadId ? this.runtime.adapters.get(thread.harnessId)?.manifest.name || thread.harnessId : null,
      agentRole: thread.parentThreadId ? 'worker' : null,
      gitInfo: thread.gitInfo || null,
      sessionId: thread.id,
      forkedFromId: thread.forkedFrom ?? null,
      parentThreadId: thread.parentThreadId ?? null,
      harnessChain: (thread.harnessChain ?? []).map(e => ({ harnessId: externalId(e.harnessId), at: e.at })),
      pendingHarnessSwitch: thread.pendingHandoff ? {
        checkpointId: thread.pendingHandoff.checkpointId,
        fromHarnessId: externalId(thread.pendingHandoff.fromHarnessId),
        toHarnessId: externalId(thread.pendingHandoff.toHarnessId || thread.harnessId),
        phase: thread.pendingHandoff.phase || 'ready',
        intent: thread.pendingHandoff.intent || 'continue',
        note: thread.pendingHandoff.note ?? null,
      } : null,
      canAcceptDirectInput: thread.nativeReadOnly !== true,
      historyMode: 'legacy',
      isPinned: false,
      extra: null,
      isolation: thread.isolation ?? 'shared',
      workspace: thread.workspace ? { mode: thread.workspace.mode, branch: thread.workspace.branch, root: thread.workspace.root } : null,
      turns: includeTurns ? this.runtime.core.turns.turnsForThread(thread.id).map(t => this.turn(t)) : [],
    };
  }

  capabilities(id, catalog) {
    const cap = this.runtime.getCapabilities(id);
    return {
      configuration: {
        selectModel: Boolean(cap.model?.selection),
        selectThinkingOption: Boolean(cap.model?.thinkingLevel),
        selectPermissionMode: Boolean(catalog.permissionModes?.length),
        permissionModeScope: 'live',
      },
      history: { fork: Boolean(cap.session?.fork), forkAcrossCwd: false, rollbackLastTurn: Boolean(cap.session?.forkFromMessage) },
      workspace: { git: true, worktree: true, finalDiff: true, nativeDiff: Boolean(cap.workspace?.nativeDiff), nativePatch: Boolean(cap.workspace?.nativePatch) },
    };
  }

  async inspect(id) {
    const local = ALIASES[id] || id;
    if (!this.runtime.adapters.has(local)) {
      return { status: 'notInstalled', error: { code: 'UNSUPPORTED', message: `Harness Mix has no adapter for ${id}`, retryable: false } };
    }
    if (!this.runtime.status[local]?.available) {
      return { status: 'unavailable', error: { code: 'UNAVAILABLE', message: this.runtime.status[local]?.detail || 'Harness unavailable', retryable: true } };
    }
    if (this.inspecting.has(local)) return this.inspecting.get(local);
    const pending = (async () => {
      try {
        let catalog = await this.runtime.describe(local);
        if (catalog.models === null) {
          const adapter = this.runtime.adapters.get(local);
          const probe = await adapter.open({ thread: { cwd: os.tmpdir(), nativeSessionId: randomUUID(), options: {} }, emit: () => {}, diagnostic: () => {} });
          try { catalog = await adapter.describeFor(probe); this.runtime.catalogs.set(local, catalog); }
          finally { await adapter.close(probe); }
        }
        const thinkingOptions = (catalog.thinkingLevels || []).map(x => ({ id: x.id, label: x.label || x.id }));
        const levelId = entry => (typeof entry === 'string' ? entry : entry?.id);
        for (const sourceModel of catalog.models || []) {
          for (const entry of sourceModel.efforts || []) {
            const effortId = levelId(entry);
            if (effortId && !thinkingOptions.some(o => o.id === effortId)) {
              thinkingOptions.push({ id: effortId, label: (typeof entry === 'object' && entry?.label) || effortId });
            }
          }
        }
        const defaultThinking = (catalog.thinkingLevels || []).find(x => x.default === true)?.id;
        const thinkingIds = thinkingOptions.map(o => o.id);
        const sourceModels = catalog.models || [];
        const models = sourceModels.map(m => {
          const supported = Array.isArray(m.efforts)
            ? m.efforts.map(levelId).filter(effortId => effortId && thinkingIds.includes(effortId))
            : thinkingIds;
          return { ref: modelRef(m), label: m.name || m.id, ...(supported.length ? { supportedThinkingOptionIds: supported } : {}) };
        });
        const defaultSource = sourceModels.find(m => m && m.isDefault === true) || sourceModels[0];
        const result = {
          status: 'ready',
          catalog: {
            models,
            ...(defaultSource ? { defaultModel: modelRef(defaultSource) } : {}),
            thinkingOptions,
            ...(defaultThinking ? { defaultThinkingOptionId: defaultThinking } : {}),
          },
          capabilities: this.capabilities(local, catalog),
        };
        if (catalog.permissionModes?.length) {
          result.permissionModes = {
            modes: catalog.permissionModes.map(m => ({
              id: m.id,
              label: m.label || m.name || m.id,
              ...((m.description || m.hint) ? { description: m.description || m.hint } : {}),
              ...(m.dangerous ? { dangerous: true } : {}),
            })),
            defaultModeId: catalog.permissionModes.find(m => m.default)?.id || catalog.permissionModes[0].id,
          };
        }
        return result;
      } catch (error) {
        return { status: 'error', error: { code: 'INSPECTION_FAILED', message: error.message, retryable: !error.harnessExited } };
      }
    })().finally(() => {
      this.inspecting.delete(local);
    });
    this.inspecting.set(local, pending);
    return pending;
  }

  configuration(thread) {
    const catalogEntry = this.runtime.catalogs?.get(thread.harnessId);
    const models = catalogEntry?.models || thread.models || [];
    const configured = thread.options?.model;
    const actual = thread.model;
    const exact = candidate => candidate && models.find(model => modelRef(model).id === modelRef(candidate).id);
    const matches = actual ? models.filter(model => model.id === actual.id && (!actual.provider || model.provider === actual.provider)) : [];
    const selected = exact(configured) || exact(actual) || (matches.length === 1 ? matches[0] : null) || actual || configured;
    const levelId = entry => (typeof entry === 'string' ? entry : entry?.id);
    const globalLevels = (catalogEntry?.thinkingLevels || []).map(l => ({ id: l.id, label: l.label || l.id }));
    const selectedEntry = selected ? models.find(m => m.id === selected.id && (!selected.provider || !m.provider || m.provider === selected.provider)) : null;
    const thinkingOptions = Array.isArray(selectedEntry?.efforts)
      ? selectedEntry.efforts.map(entry => {
        const effortId = levelId(entry);
        return effortId ? { id: effortId, label: (typeof entry === 'object' && entry?.label) || effortId } : null;
      }).filter(Boolean)
      : globalLevels;
    const thinking = thread.options?.thinking;
    const selectedLabel = selectedEntry ? (selectedEntry.name || selectedEntry.id) : (typeof selected === 'object' && selected ? (selected.name || selected.id) : selected);
    return {
      ...(selected ? { effectiveModel: modelRef(selected) } : {}),
      ...(selectedLabel ? { resolvedModelLabel: String(selectedLabel) } : {}),
      ...(thinking && (!thinkingOptions.length || thinkingOptions.some(o => o.id === thinking)) ? { effectiveThinkingOptionId: thinking } : {}),
      ...(thinkingOptions.length ? { availableThinkingOptions: thinkingOptions } : {}),
      ...(thread.options?.permissionMode ? { effectivePermissionModeId: thread.options.permissionMode } : {}),
    };
  }

  async resolveModel(harnessId, ref) {
    if (!ref) return undefined;
    let catalog = await this.runtime.describe(harnessId);
    if (!Array.isArray(catalog?.models)) {
      await this.inspect(harnessId);
      catalog = await this.runtime.describe(harnessId);
    }
    const models = Array.isArray(catalog?.models) ? catalog.models : [];
    const model = models.find(m => modelRef(m).id === ref.id);
    if (!model) throw new Error('Selected model is no longer in the native catalog');
    return model;
  }

  normalizeAgentRef(input) {
    const raw = String(input ?? '').trim();
    if (!raw) return raw;
    const candidates = [raw];
    if (ALIASES[raw]) candidates.push(ALIASES[raw]);
    const legacy = /^harnessmix\/([a-z0-9-]+)-native(?:@.+)?$/i.exec(raw);
    if (legacy) { candidates.push(legacy[1]); if (ALIASES[legacy[1]]) candidates.push(ALIASES[legacy[1]]); }
    try {
      const route = raw.startsWith('harnessmix/plugin-v1@') ? decodeRoute(raw) : null;
      if (route?.harnessId) { candidates.push(route.harnessId); if (ALIASES[route.harnessId]) candidates.push(ALIASES[route.harnessId]); }
    } catch { /* invalid route falls through */ }
    for (const candidate of candidates) {
      const resolved = this.runtime.resolveHarnessId(candidate);
      if (resolved) return resolved;
    }
    return raw;
  }

  async request(method, params = {}) {
    ensureProtocolRoutes(this);
    const globalHandler = this.routes.get(method);
    if (globalHandler) return globalHandler(params);

    const thread = typeof this.thread === 'function'
      ? this.thread(params.threadId)
      : this.runtime?.threads?.find(t => t.id === params.threadId);
    if (!thread) {
      if (method === 'harnessmix/thread/usage/inspect') return { threadId: params.threadId, usage: null };
      if (method === 'harnessmix/thread/team/inspect') return { team: null, snapshots: [] };
      if (method.startsWith('harnessmix/')) throw new Error(`Harness Mix does not implement ${method}`);
      return undefined;
    }

    const threadHandler = this.threadRoutes.get(method);
    if (threadHandler) return threadHandler(thread, params);
    throw new Error(`Harness Mix native bridge does not support ${method} for this thread`);
  }

  onCore(event, projected) {
    const { threadId, turnId } = event;
    const item = projected.item;
    const notify = (method, extra) => this.emit({ method, params: { threadId, turnId, ...extra } });
    if (event.type === 'usage.updated') {
      this.emit({ method: 'harnessmix/thread/usage/updated', params: { threadId, usage: projectUsage(projected.thread?.usage) } });
    }
    if (projected.items) {
      for (const file of projected.items) this.onCore({ ...event, type: 'item.updated' }, { item: file });
      const diffText = projected.items.map(i => projectItem(i)?.changes?.map(c => c.diff).filter(Boolean).join('\n')).filter(Boolean).join('\n');
      const diffKey = `${threadId}\0${turnId}`;
      const lastDiff = this.turnDiffs.get(diffKey);
      if (diffText !== lastDiff && (diffText || lastDiff !== undefined)) {
        if (this.turnDiffs.size > 200) this.turnDiffs.delete(this.turnDiffs.keys().next().value);
        this.turnDiffs.set(diffKey, diffText);
        notify('turn/diff/updated', { diff: diffText });
      }
    }
    if (event.type === 'plan.updated' && item) {
      notify('turn/plan/updated', {
        explanation: null,
        plan: (item.entries || []).map(e => ({
          step: e.text || e.title || e.step,
          status: e.status === 'done' || e.status === 'completed' ? 'completed' : e.status === 'in_progress' ? 'inProgress' : 'pending',
        })),
      });
    }
    if (event.type === 'turn.started') {
      notify('turn/started', { turn: this.turn(projected.turn) });
      notify('thread/status/changed', { status: { type: 'active', activeFlags: [] } });
    }
    if (item) {
      const converted = projectItem(item);
      if (converted) {
        const previous = this.published.get(item.id);
        if (!previous) notify('item/started', { item: converted, startedAtMs: item.createdAt ?? Date.now() });
        if (item.type === 'agent_message' && item.content?.length > (previous?.content?.length || 0)) {
          notify('item/agentMessage/delta', { itemId: item.id, delta: item.content.slice(previous?.content?.length || 0) });
        }
        if (item.type === 'reasoning' && item.content?.length > (previous?.content?.length || 0)) {
          notify('item/reasoning/summaryTextDelta', { itemId: item.id, summaryIndex: 0, delta: item.content.slice(previous?.content?.length || 0) });
        }
        if (terminal(item.status) && (!terminal(previous?.status) || ['file_change', 'tool_call'].includes(item.type) && JSON.stringify(converted) !== JSON.stringify(projectItem(previous)))) {
          notify('item/completed', { item: converted, completedAtMs: item.updatedAt ?? item.createdAt ?? Date.now() });
        }
        this.published.set(item.id, structuredClone(item));
        if (this.published.size > 200) {
          const oldest = this.published.keys().next().value;
          if (oldest) this.published.delete(oldest);
        }
      }
      if (['approval', 'question'].includes(item.type) && event.type === 'item.started') {
        const id = `harness-mix:approval:${item.id}`;
        this.approvals.set(id, { threadId, requestId: item.requestId, item });
        const question = item.type === 'question' || item.method === 'select';
        this.emit({
          id,
          method: question ? 'item/tool/requestUserInput' : 'item/commandExecution/requestApproval',
          params: {
            threadId,
            turnId,
            itemId: item.id,
            ...(question ? {
              questions: [{
                id: item.requestId,
                header: 'Harness',
                question: item.message || item.title || 'Native Harness input',
                isOther: true,
                isSecret: false,
                options: item.options?.map(o => ({
                  label: typeof o === 'string' ? o : o.label || o.id,
                  description: typeof o === 'string' ? o : o.description || o.label || o.id,
                })) || null,
              }],
            } : { reason: item.message || item.title, command: null, cwd: this.thread(threadId)?.cwd, availableDecisions: ['accept', 'decline'] }),
          },
        });
      }
    }
    if (event.type === 'turn.waiting') notify('thread/status/changed', { status: { type: 'active', activeFlags: [] } });
    if (event.type === 'turn.resumed') notify('thread/status/changed', { status: { type: 'active', activeFlags: [] } });
    if (event.type.startsWith('turn.') && projected.turn && terminal(projected.turn.status)) {
      notify('turn/completed', { turn: this.turn(projected.turn) });
      notify('thread/status/changed', { status: { type: 'idle' } });
      if (Array.isArray(projected.turn.itemIds)) {
        for (const id of projected.turn.itemIds) this.published.delete(id);
      }
      for (const [id, app] of this.approvals.entries()) {
        if (app.threadId === threadId) this.approvals.delete(id);
      }
      if (projected.turn.status === 'completed') {
        setTimeout(async () => {
          const queue = this.getQueue(threadId);
          const currentThread = this.thread(threadId);
          if (queue.length > 0 && currentThread && !this.runtime.execution.isRunning(threadId) && !this.steering.has(threadId) && !this.runtime.sending?.has(threadId)) {
            try {
              await this.startQueuedSubmission(currentThread, queue[0]);
            } catch (err) {
              console.error(`Failed to auto-drain queued submission for thread ${threadId}:`, err);
            }
          }
        }, 2500);
      }
    }
  }

  async startQueuedSubmission(thread, submission) {
    if (this.queueStarts.has(submission.id)) throw new Error('Queued submission is already starting');
    this.queueStarts.add(submission.id);
    try {
      const { text, attachments } = await prepareInput(submission.input, thread.cwd);
      if (attachments.length && !this.runtime.getCapabilities(thread.harnessId).conversation.attachments) {
        throw new Error('当前 Harness 不支持图片附件');
      }
      let started;
      if (this.runtime.execution.isRunning(thread.id)) {
        const turnId = await this.steerExclusive(thread, thread.currentTurn?.id, text, attachments);
        started = this.runtime.core.getTurn(turnId) || thread.currentTurn;
      } else {
        started = await this.startNativeTurn(thread, text, attachments);
      }
      const queue = this.getQueue(thread.id);
      const idx = queue.findIndex(item => item.id === submission.id);
      if (idx !== -1) {
        queue.splice(idx, 1);
        this.emitQueueChanged(thread.id);
      }
      return started;
    } finally {
      this.queueStarts.delete(submission.id);
    }
  }

  async startNativeTurn(thread, text, attachments, commandId, turnPermissions) {
    const before = thread.currentTurn?.id;
    for (let i = 0; i < 100 && this.runtime.sending?.has(thread.id) && !this.runtime.execution.isRunning(thread.id); i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    let failure;
    const running = (commandId
      ? this.runtime.executeCommand(thread.id, commandId)
      : this.runtime.send(thread.id, text, { attachments, turnPermissions })).catch(error => { failure = error; });
    for (let attempt = 0; attempt < 600 && thread.currentTurn?.id === before && !failure; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (failure) throw failure;
    if (!thread.currentTurn || thread.currentTurn.id === before) throw new Error('Native turn did not start');
    void running;
    return thread.currentTurn;
  }

  async steerThread(thread, { expectedTurnId, text, attachments, messageKey, fingerprint }) {
    if (messageKey) {
      const receipt = this.steerReceipts.get(messageKey);
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw new Error('Conflicting steering payload for the same message');
        return { turnId: await receipt.promise };
      }
    }
    if (this.steering.has(thread.id)) throw new Error('This Thread is already changing direction');
    const work = this.steerExclusive(thread, expectedTurnId, text, attachments);
    this.steering.set(thread.id, work);
    if (messageKey) {
      if (this.steerReceipts.size >= 200) this.steerReceipts.delete(this.steerReceipts.keys().next().value);
      this.steerReceipts.set(messageKey, { fingerprint, promise: work });
    }
    try {
      return { turnId: await work };
    } finally {
      this.steering.delete(thread.id);
    }
  }

  async steerExclusive(thread, expectedTurnId, text, attachments) {
    const active = this.runtime.execution.isRunning(thread.id) ? thread.currentTurn : null;
    if (active) {
      if (active.id !== expectedTurnId) throw new Error('The active Turn no longer matches the steering target');
      await this.runtime.cancel(thread.id);
      const settled = () => !this.runtime.execution.isRunning(thread.id) && !thread.reviewPending && !this.runtime.sending?.has(thread.id);
      const deadline = Date.now() + 20_000;
      while (!settled() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      if (!settled()) throw new Error('Timed out waiting for the previous Turn to settle');
    } else {
      const last = thread.currentTurn;
      if (last && last.id !== expectedTurnId) throw new Error('The active Turn no longer matches the steering target');
    }
    const started = await this.startNativeTurn(thread, text, attachments);
    return started.id;
  }

  async respond(message) {
    const pending = this.approvals.get(message.id);
    if (!pending) return false;
    if (message.error) throw new Error(message.error.message || 'Approval UI error');
    const rawAnswers = message.result?.answers?.[pending.requestId]?.answers;
    const answer = Array.isArray(rawAnswers) && rawAnswers.length > 1 ? JSON.stringify(rawAnswers) : (rawAnswers?.[0] ?? '');
    const decision = message.result?.decision;
    const response = pending.item.type === 'question' ? { value: answer || '' }
      : pending.item.method === 'select' ? { value: answer || '' }
        : { confirmed: decision === 'accept' || decision === 'acceptForSession' };
    await this.runtime.respondApproval(pending.threadId, pending.requestId, response);
    this.approvals.delete(message.id);
    return true;
  }

  close() {
    this.closed = true;
    this.codexAccounts.close();
    this.unsubscribe();
    this.unsubscribeRuntime();
    for (const timer of this.queueNotifications.values()) clearTimeout(timer);
    this.queueNotifications.clear();
  }
}

module.exports = { NativeProtocol, decodeRoute, projectItem, routeModel };
