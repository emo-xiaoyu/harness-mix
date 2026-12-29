'use strict';

const { randomUUID } = require('node:crypto');
const { prepareInput } = require('../input');
const { projectUsage, projectAccountCredits } = require('../usage');
const { mergeThreadPage } = require('../thread-list');
const { projectIdsForThread } = require('../codex-projects');
const { errorActions } = require('../../harness-adapter/error-kind');
const { ALIASES, HARNESS_AUTH_INFO, externalId, decodeRoute } = require('../harness-meta');
const { pickTurnPermissions } = require('../item-projector');

function registerThreadRoutes(routes, threadRoutes, proto) {
  // Routes that work without requiring an already-owned thread
  routes.set('harnessmix/harness/turn-error', params => {
    const thread = proto.thread(params.threadId);
    if (!thread) throw new Error('Unknown thread');
    const kind = thread.errorKind ?? null;
    const meta = HARNESS_AUTH_INFO[externalId(thread.harnessId)] || HARNESS_AUTH_INFO[thread.harnessId];
    return {
      threadId: thread.id,
      error: thread.error ?? null,
      errorKind: kind,
      actions: kind ? errorActions(kind, { canLogin: Boolean(meta?.loginCommand) }) : [],
    };
  });

  routes.set('harnessmix/thread/list', params => mergeThreadPage(
    { data: [], nextCursor: null },
    proto.runtime.threads,
    params || {},
    thread => proto.projectThread(thread, false),
    projectIdsForThread,
  ));

  routes.set('harnessmix/thread/ownership/list', params => ({
    threads: params.threadIds.map(id => ({
      threadId: id,
      owner: proto.owns(id) ? 'external' : 'codex',
      ...(proto.owns(id) ? { harnessId: externalId(proto.thread(id).harnessId) } : {}),
    })),
  }));

  routes.set('harnessmix/thread/inspect', async params => {
    const thread = proto.thread(params.threadId);
    if (!thread) return { owner: 'codex', locked: true };
    const catalog = await proto.runtime.describe(thread.harnessId);
    const usage = typeof proto.runtime.core?.getThread === 'function' ? proto.runtime.core.getThread(thread.id)?.usage : undefined;
    const adapter = proto.runtime.adapters && typeof proto.runtime.adapters.get === 'function' ? proto.runtime.adapters.get(thread.harnessId) : null;
    const rawCredits = adapter && typeof adapter.credits === 'function' ? adapter.credits() : null;
    const credits = projectAccountCredits(rawCredits);
    const projectedUsage = usage ? projectUsage(usage) : null;
    return {
      owner: 'external',
      harnessId: externalId(thread.harnessId),
      transportModelId: proto.threadRouteModel(thread),
      locked: true,
      ...proto.configuration(thread),
      history: proto.capabilities(thread.harnessId, catalog).history,
      workspace: await proto.runtime.inspectThreadWorkspace(thread.id),
      ...(projectedUsage ? { usage: projectedUsage } : {}),
      ...(credits ? { accountCredits: credits } : {}),
    };
  });

  routes.set('thread/start', async params => {
    const route = decodeRoute(params.model);
    const accountContext = typeof params.__harnessmixAccountId === 'string'
      ? proto.codexAccounts.executionContext(params.__harnessmixAccountId)
      : null;
    if (!route && !accountContext) return undefined;
    const effectiveRoute = route || { harnessId: 'codex-harness', ...(typeof params.model === 'string' ? { model: { id: params.model } } : {}) };
    const id = ALIASES[effectiveRoute.harnessId] || effectiveRoute.harnessId;
    if (!proto.runtime.adapters.has(id)) throw new Error(`Unsupported Harness: ${id}`);
    if (params.ephemeral && params.threadSource && params.threadSource !== 'user') {
      throw new Error('Ephemeral background thread is not supported');
    }
    const isWorktree = params.worktree === true || params.options?.worktree === true;
    const selectedModel = accountContext && typeof params.model === 'string'
      ? (await proto.runtime.describe(id)).models.find(model => model.id === params.model)
      : await proto.resolveModel(id, effectiveRoute.model);
    const created = await proto.runtime.createThread({
      harnessId: id,
      cwd: params.cwd,
      ephemeral: params.ephemeral === true,
      worktree: isWorktree,
      options: {
        model: selectedModel,
        thinking: effectiveRoute.thinkingOptionId,
        permissionMode: effectiveRoute.permissionModeId,
        ...(accountContext || {}),
        ...(isWorktree ? { worktree: true } : {}),
        ...(pickTurnPermissions(params) ? { turnPermissions: pickTurnPermissions(params) } : {}),
      },
    });
    if (created.error) throw new Error(created.error);
    return {
      thread: proto.projectThread(created),
      model: params.model,
      modelProvider: 'harness-mix',
      cwd: created.cwd,
      approvalPolicy: params.approvalPolicy || 'on-request',
      sandbox: params.sandbox || { type: 'workspaceWrite', writableRoots: [created.cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
      reasoningEffort: null,
    };
  });

  routes.set('harnessmix/thread/workspace/review', params => proto.runtime.reviewThreadWorkspace(params.threadId));
  routes.set('harnessmix/thread/workspace/apply', params => proto.runtime.applyThreadWorkspace(params.threadId, params.digest));
  routes.set('harnessmix/thread/workspace/discard', params => proto.runtime.discardThreadWorkspace(params.threadId));
  routes.set('harnessmix/thread/workspace/push', params => proto.runtime.pushThreadWorkspace(params.threadId, params));
  routes.set('harnessmix/thread/verification/get', params => proto.runtime.verificationState(params.threadId));
  routes.set('harnessmix/thread/verification/configure', params => proto.runtime.configureVerification(params.threadId, params.policy));
  routes.set('harnessmix/thread/verification/run', params => proto.runtime.runVerification(params.threadId));

  // Owned-thread routes (dispatched only when thread is owned by Harness Mix)
  threadRoutes.set('thread/read', (thread, params) => ({ thread: proto.projectThread(thread, params.includeTurns !== false) }));

  threadRoutes.set('thread/queue/list', thread => ({
    data: proto.getQueue(thread.id).map(item => ({
      id: item.id,
      input: item.input,
      clientUserMessageId: item.clientUserMessageId,
      createdAt: item.createdAt,
    })),
    nextCursor: null,
  }));

  threadRoutes.set('thread/queue/add', (thread, params) => {
    const input = Array.isArray(params.input) ? params.input : [];
    if (!input.length) throw new Error('Queue submission requires non-empty input');
    const queue = proto.getQueue(thread.id);
    const submission = {
      id: randomUUID(),
      input,
      clientUserMessageId: typeof params.clientUserMessageId === 'string' && params.clientUserMessageId ? params.clientUserMessageId : null,
      createdAt: Date.now(),
    };
    queue.push(submission);
    proto.emitQueueChanged(thread.id);
    return { queuedSubmission: submission };
  });

  threadRoutes.set('thread/queue/delete', (thread, params) => {
    const queue = proto.getQueue(thread.id);
    const idx = queue.findIndex(item => item.id === params.queuedSubmissionId);
    if (idx !== -1) {
      queue.splice(idx, 1);
      proto.emitQueueChanged(thread.id);
      return { deleted: true };
    }
    return { deleted: false };
  });

  threadRoutes.set('thread/queue/update', (thread, params) => {
    const item = proto.getQueue(thread.id).find(it => it.id === params.queuedSubmissionId);
    if (!item) throw new Error('Queued submission not found');
    if (Array.isArray(params.input)) item.input = params.input;
    proto.emitQueueChanged(thread.id);
    return { queuedSubmission: item };
  });

  threadRoutes.set('thread/queue/reorder', (thread, params) => {
    const queue = proto.getQueue(thread.id);
    const ids = Array.isArray(params.queuedSubmissionIds) ? params.queuedSubmissionIds : [];
    const map = new Map(queue.map(item => [item.id, item]));
    const reordered = ids.map(id => map.get(id)).filter(Boolean);
    for (const item of queue) {
      if (!ids.includes(item.id)) reordered.push(item);
    }
    proto.queues.set(thread.id, reordered);
    proto.emitQueueChanged(thread.id);
    return {};
  });

  threadRoutes.set('thread/queue/start', async (thread, params) => {
    const queue = proto.getQueue(thread.id);
    const idx = params.queuedSubmissionId
      ? queue.findIndex(item => item.id === params.queuedSubmissionId)
      : 0;
    if (idx === -1 || !queue[idx]) throw new Error('Queued submission not found');
    return { turn: proto.turn(await proto.startQueuedSubmission(thread, queue[idx])) };
  });

  threadRoutes.set('thread/metadata/update', async (thread, params) => ({
    thread: proto.projectThread(await proto.runtime.updateThreadMetadata(thread.id, params.gitInfo)),
  }));

  threadRoutes.set('thread/settings/update', async (thread, params) => {
    const picked = pickTurnPermissions(params);
    if (picked) await proto.runtime.setOptions(thread.id, { turnPermissions: { ...(thread.options?.turnPermissions ?? {}), ...picked } });
    return {};
  });

  threadRoutes.set('thread/section/move', async (thread, params) => {
    if (params.sectionId !== null && (typeof params.sectionId !== 'string' || !params.sectionId)) throw new Error('Invalid sectionId');
    let section = null;
    if (params.sectionId !== null) {
      if (!proto.requestOfficial) throw new Error('Official section catalog unavailable');
      let cursor = null;
      do {
        const page = await proto.requestOfficial('threadSection/list', { cursor, limit: 100 });
        section = page.data.find(entry => entry.id === params.sectionId) || null;
        cursor = page.nextCursor;
      } while (!section && cursor);
      if (!section) throw new Error('Unknown thread section');
    }
    await proto.runtime.setThreadSection(thread.id, section, params.beforeThreadId);
    return {};
  });

  threadRoutes.set('thread/resume', thread => {
    const perms = thread.options?.turnPermissions ?? null;
    return {
      thread: proto.projectThread(thread),
      model: proto.threadRouteModel(thread),
      modelProvider: 'harness-mix',
      cwd: thread.cwd,
      approvalPolicy: perms?.approvalPolicy ?? 'on-request',
      approvalsReviewer: perms?.approvalsReviewer ?? null,
      sandbox: perms?.sandboxPolicy ?? { type: 'workspaceWrite', writableRoots: [thread.cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
      reasoningEffort: null,
    };
  });

  threadRoutes.set('turn/start', async (thread, params) => {
    const { text, attachments } = await prepareInput(params.input, thread.cwd);
    const resumePrompt = !text.trim() && !attachments.length;
    return { turn: proto.turn(await proto.startNativeTurn(thread, resumePrompt ? '继续' : text, attachments, undefined, pickTurnPermissions(params))) };
  });

  threadRoutes.set('turn/steer', async (thread, params) => {
    const input = Array.isArray(params.input) ? params.input : [];
    if (!input.length) throw new Error('Native steering currently accepts non-empty text input only');
    const { text, attachments } = await prepareInput(input, thread.cwd);
    if (!text.trim() && !attachments.length) throw new Error('Native steering requires non-empty text or images');
    if (attachments.length && !proto.runtime.getCapabilities(thread.harnessId).conversation.attachments) throw new Error('当前 Harness 不支持图片附件');
    const expectedTurnId = params.expectedTurnId;
    if (typeof expectedTurnId !== 'string' || !expectedTurnId) throw new Error('Native steering requires the active Turn identity');
    return proto.steerThread(thread, {
      expectedTurnId,
      text,
      attachments,
      messageKey: typeof params.clientUserMessageId === 'string' && params.clientUserMessageId
        ? `${thread.id}\0${params.clientUserMessageId}` : null,
      fingerprint: JSON.stringify({ expectedTurnId, input }),
    });
  });

  threadRoutes.set('turn/interrupt', async thread => {
    await proto.runtime.cancel(thread.id, { interrupt: true });
    return {};
  });

  threadRoutes.set('thread/rollback', async (thread, params) => ({
    thread: proto.projectThread(await proto.runtime.rollbackThread(thread.id, params.numTurns)),
  }));

  threadRoutes.set('thread/name/set', async (thread, params) => {
    await proto.runtime.renameThread(thread.id, params.name);
    return {};
  });

  const archiveHandler = isArchive => async thread => {
    await proto.runtime.setThreadArchived(thread.id, isArchive);
    if (isArchive) {
      proto.emit({ method: 'thread/archived', params: { threadId: thread.id } });
      return {};
    }
    const projected = proto.projectThread(thread);
    proto.emit({ method: 'thread/unarchived', params: { thread: projected } });
    return { thread: projected };
  };
  threadRoutes.set('thread/archive', archiveHandler(true));
  threadRoutes.set('thread/unarchive', archiveHandler(false));

  threadRoutes.set('thread/loaded/list', () => ({ data: [...proto.runtime.sessions.keys()] }));

  threadRoutes.set('harnessmix/thread/usage/inspect', async (thread, params) => {
    const usage = params.refresh === 'exact' ? await proto.runtime.refreshUsage(thread.id) : proto.runtime.core.getThread(thread.id)?.usage;
    const adapter = proto.runtime.adapters.get(thread.harnessId);
    let rawCredits = adapter && typeof adapter.credits === 'function' ? adapter.credits() : null;
    if (!rawCredits && adapter && typeof adapter.refreshCredits === 'function') {
      try { rawCredits = await adapter.refreshCredits(); } catch { /* best effort */ }
    } else if (adapter && params.refresh === 'exact' && typeof adapter.refreshCredits === 'function') {
      try { await adapter.refreshCredits(); } catch { /* best effort */ }
      rawCredits = adapter && typeof adapter.credits === 'function' ? adapter.credits() : null;
    }
    const credits = projectAccountCredits(rawCredits);
    return {
      threadId: thread.id,
      usage: projectUsage(usage),
      ...(credits ? { accountCredits: credits } : {}),
    };
  });

  threadRoutes.set('harnessmix/thread/command/execute', async (thread, params) => {
    if (params.arguments && Object.keys(params.arguments).length) throw new Error('This command does not accept arguments');
    const turn = await proto.startNativeTurn(thread, '', undefined, params.commandId);
    return { accepted: true, turnId: turn.id };
  });

  threadRoutes.set('harnessmix/thread/model/select', async (thread, params) => {
    await proto.runtime.setModel(thread.id, await proto.resolveModel(thread.harnessId, params.model));
    return proto.configuration(thread);
  });

  threadRoutes.set('harnessmix/thread/thinking/select', async (thread, params) => {
    await proto.runtime.setThinking(thread.id, params.thinkingOptionId);
    return proto.configuration(thread);
  });

  threadRoutes.set('harnessmix/thread/permission-mode/select', async (thread, params) => {
    await proto.runtime.setOptions(thread.id, { permissionMode: params.permissionModeId });
    return proto.configuration(thread);
  });

  threadRoutes.set('harnessmix/thread/harness/switch', async (thread, params) => {
    const result = await proto.runtime.switchHarness(thread.id, ALIASES[params.harnessId] || params.harnessId, {
      note: typeof params.note === 'string' ? params.note : undefined,
      intent: params.intent,
      includes: params.includes,
    });
    return { ...result, fromHarnessId: externalId(result.fromHarnessId), toHarnessId: externalId(result.toHarnessId) };
  });

  const forkHandler = isExternal => async (thread, params) => {
    if (params.ephemeral || params.threadSource || params.excludeTurns) {
      throw new Error('Ephemeral fork is not supported');
    }
    const messageId = params.lastTurnId ? thread.messages.find(m => m.coreTurnId === params.lastTurnId)?.id : params.messageId;
    if (params.lastTurnId && !messageId) throw new Error('Unknown fork turn');
    const fork = await proto.runtime.forkThread(thread.id, messageId);
    return isExternal ? { threadId: fork.id } : { thread: proto.projectThread(fork) };
  };
  threadRoutes.set('thread/fork', forkHandler(false));
  threadRoutes.set('harnessmix/thread/fork', forkHandler(true));
}

module.exports = { registerThreadRoutes };
