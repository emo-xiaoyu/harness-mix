const { execFile } = require('node:child_process');
const { CodexAppServer } = require('./codex-app-server');
const { cliSpawn } = require('../host/jsonl');
const { recordNative } = require('../harness-adapter/fixture-recorder');
const { codexErrorInfoKey } = require('../harness-adapter/error-kind');

const manifest = {
  id: 'codex',
  name: 'Codex',
  icon: 'codex-color.svg',
  aliases: ['codex', 'codex-harness'],
  capabilities: {
    plan: true, streaming: true, thinking: true, tools: true,
    approvals: true, questions: true, models: true, thinkingLevels: true,
    permissionModes: true, resume: true, fork: true, forkFromMessage: true,
    compaction: true, nativeDiff: true, nativePatch: true,
    usage: true, contextUsage: true, cost: false, attachments: true,
    collaborationTools: true,
  },
};

const MAX_TOOL_TEXT = 24_000;

// Codex 26.917 起 permissionProfile/list 返回带 ':' 前缀的档案 id（如 ':read-only'），
// 而渲染层契约要求 permission mode id 只能是 [A-Za-z0-9._~-] 且不超过 128 字符。
// 非安全 id 经 base64url 往返编码，UI 侧只见安全 id，发往原生 app-server 前解码还原；
// 编码后仍超长的病态 id 退化为 sha256 摘要 id（进程内索引保留回查）。
// 内置 'default' 档案 id 是保留名：与其同名的原生档案必须编码，避免目录冲突。
const PERMISSION_MODE_SAFE_ID = /^[A-Za-z0-9._~-]+$/;
const PERMISSION_MODE_ENCODED_PREFIX = 'b64u-';
const PERMISSION_MODE_DIGEST_PREFIX = 'sha256-';
const PERMISSION_MODE_MAX_ID = 128;
const PERMISSION_MODE_RESERVED_ID = 'default';
const permissionModeDigestIndex = new Map();

function permissionModeTransportId(nativeId) {
  if (typeof nativeId !== 'string' || !nativeId) return undefined;
  if (
    nativeId !== PERMISSION_MODE_RESERVED_ID &&
    nativeId.length <= PERMISSION_MODE_MAX_ID &&
    PERMISSION_MODE_SAFE_ID.test(nativeId) &&
    !nativeId.startsWith(PERMISSION_MODE_ENCODED_PREFIX)
  ) {
    return nativeId;
  }
  const encoded = PERMISSION_MODE_ENCODED_PREFIX + Buffer.from(nativeId, 'utf8').toString('base64url');
  if (encoded.length <= PERMISSION_MODE_MAX_ID) return encoded;
  const digest = PERMISSION_MODE_DIGEST_PREFIX + require('node:crypto').createHash('sha256').update(nativeId, 'utf8').digest('base64url');
  permissionModeDigestIndex.set(digest, nativeId);
  return digest;
}

function permissionModeNativeId(transportId) {
  if (typeof transportId !== 'string') return transportId;
  if (transportId.startsWith(PERMISSION_MODE_DIGEST_PREFIX)) return permissionModeDigestIndex.get(transportId) ?? transportId;
  if (!transportId.startsWith(PERMISSION_MODE_ENCODED_PREFIX)) return transportId;
  return Buffer.from(transportId.slice(PERMISSION_MODE_ENCODED_PREFIX.length), 'base64url').toString('utf8');
}

// 渲染层本地化表只认显示名（Read only → 只读 等），原生档案 id 需先映射成标准显示名，
// 未知档案回退显示原生 id，避免凭空猜测语义。
const PERMISSION_PROFILE_LABELS = new Map([
  [':read-only', 'Read only'],
  [':workspace', 'Workspace write'],
  [':danger-full-access', 'Full access (dangerous)'],
  // 旧版无 ':' 前缀的档案 id
  ['read-only', 'Read only'],
  ['workspace', 'Workspace write'],
  ['workspace-write', 'Workspace write'],
  ['danger-full-access', 'Full access (dangerous)'],
]);

function text(value) {
  if (value == null) return undefined;
  const result = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return result.length > MAX_TOOL_TEXT ? `${result.slice(0, MAX_TOOL_TEXT)}\n[桌面预览已截断]` : result;
}

function modelView(model) {
  return {
    id: model.model ?? model.id,
    name: model.displayName ?? model.model ?? model.id,
    provider: 'openai',
    description: model.description,
    efforts: (model.supportedReasoningEfforts ?? []).map((entry) => ({
      id: entry.reasoningEffort,
      label: entry.reasoningEffort,
      hint: entry.description,
    })),
    defaultEffort: model.defaultReasoningEffort,
    contextWindow: model.contextWindow,
    isDefault: model.isDefault === true,
  };
}

async function listAll(host, method, params = {}) {
  const data = [];
  let cursor = null;
  do {
    const page = await host.request(method, { ...params, ...(cursor ? { cursor } : {}) });
    data.push(...(page?.data ?? []));
    cursor = page?.nextCursor ?? null;
  } while (cursor);
  return data;
}

function toolTitle(item) {
  if (!item) return 'Codex 工具';
  if (item.type === 'commandExecution') return 'exec_command';
  if (item.type === 'fileChange') return 'edit';
  if (item.type === 'mcpToolCall') return `${item.server}/${item.tool}`;
  if (item.type === 'dynamicToolCall') return [item.namespace, item.tool].filter(Boolean).join('/') || '工具';
  if (item.type === 'collabAgentToolCall') return `Agent · ${item.tool}`;
  if (item.type === 'webSearch') return '搜索网页';
  if (item.type === 'imageView') return '查看图片';
  if (item.type === 'imageGeneration') return '生成图片';
  if (item.type === 'subAgentActivity') return `子 Agent · ${item.kind}`;
  return item.type || 'Codex 工具';
}

function toolState(item) {
  const status = item?.status;
  if (['completed', 'success'].includes(status)) return 'done';
  if (['failed', 'declined', 'error'].includes(status)) return 'error';
  return 'running';
}

function toolInput(item) {
  if (item?.type === 'commandExecution') return item.command;
  if (item?.type === 'fileChange') return (item.changes ?? []).map(change => change.path).filter(Boolean).join('\n') || undefined;
  if (item?.type === 'mcpToolCall' || item?.type === 'dynamicToolCall') return text(item.arguments);
  if (item?.type === 'collabAgentToolCall') return item.prompt;
  if (item?.type === 'imageView') return item.path;
  return undefined;
}

function toolOutput(item, session) {
  if (item?.type === 'commandExecution') return item.aggregatedOutput ?? session?.state?.toolOutput.get(item.id);
  if (item?.type === 'mcpToolCall') return text(item.result ?? item.error);
  if (item?.type === 'dynamicToolCall') return text(item.contentItems);
  return session?.state?.toolOutput.get(item?.id);
}

function nativeChanges(item, complete = false) {
  return (item?.changes ?? []).map((change) => ({
    path: change.path,
    patch: change.diff,
    changeType: change.kind?.type ?? change.kind ?? 'modified',
    complete,
    nativeRef: { toolCallId: item.id },
  }));
}

function usageView(tokenUsage) {
  if (!tokenUsage) return undefined;
  const last = tokenUsage.last ?? {};
  const total = tokenUsage.total ?? {};
  const tokens = Number.isFinite(last.totalTokens) ? last.totalTokens : null;
  const contextWindow = Number.isFinite(tokenUsage.modelContextWindow) ? tokenUsage.modelContextWindow : 128_000;
  return {
    tokens,
    contextWindow,
    contextPercent: tokens != null && contextWindow ? 100 * tokens / contextWindow : null,
    inputTokens: total.inputTokens ?? null,
    outputTokens: total.outputTokens ?? null,
    cachedInputTokens: total.cachedInputTokens ?? null,
    reasoningOutputTokens: total.reasoningOutputTokens ?? null,
  };
}

/** Skill name → UI 契约 id（[A-Za-z0-9._:-]+，≤128）；"Agent Browser" → "agent-browser" */
function slugifySkillId(name) {
  if (typeof name !== 'string') return '';
  return name.trim().toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128);
}

function emitTool(item, session, emit, state = toolState(item)) {
  emit({
    kind: 'tool', toolCallId: item.id, title: toolTitle(item), state,
    input: toolInput(item), output: toolOutput(item, session),
    nativeRef: { sessionId: session.nativeSessionId, turnId: session.state.nativeTurnId, itemId: item.id, toolCallId: item.id },
  });
}

function nativeChildMessages(thread) {
  const messages = [];
  for (const turn of thread?.turns ?? []) {
    const assistantParts = [];
    for (const item of turn.items ?? []) {
      if (item.type === 'userMessage') {
        const parts = (item.content ?? []).filter(part => ['text', 'inputText'].includes(part.type))
          .map(part => ({ type: 'text', text: part.text }));
        messages.push({ info: { role: 'user', time: { created: 0 } }, parts });
      } else if (item.type === 'agentMessage') {
        assistantParts.push({ type: 'text', text: item.text ?? '' });
      } else if (item.type === 'reasoning') {
        const summary = Array.isArray(item.summary) ? item.summary.join('\n') : item.text;
        if (summary) assistantParts.push({ type: 'reasoning', text: summary });
      } else if (['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall'].includes(item.type)) {
        assistantParts.push({ type: 'tool', callID: item.id, tool: toolTitle(item),
          state: { status: toolState(item) === 'error' ? 'error' : 'completed', input: toolInput(item), output: toolOutput(item) } });
      }
    }
    if (assistantParts.length) messages.push({ info: { role: 'assistant', time: { completed: turn.status === 'completed' ? Date.now() : null } }, parts: assistantParts });
  }
  return messages;
}

async function syncNativeChildren(session) {
  if (session.state.childSync || !session.state.nativeChildren?.size) return session.state.childSync;
  session.state.childSync = (async () => {
    for (const [id, child] of session.state.nativeChildren) {
      try {
        const response = await session.host.request('thread/read', { threadId: id, includeTurns: true });
        const thread = response?.thread;
        if (thread?.id !== id) continue;
        const messages = nativeChildMessages(thread);
        const lastTurn = thread.turns?.at(-1);
        const status = child.status === 'failed' || lastTurn?.status === 'failed' ? 'failed'
          : lastTurn?.status === 'completed' ? 'success' : 'running';
        child.nativeStatus = status;
        await session.emit({ kind: 'native-subagent', nativeSessionId: id,
          title: child.title, task: child.task, status, messages });
      } catch { /* Native child may not be readable until its first turn starts. */ }
    }
  })().finally(() => { session.state.childSync = null; });
  return session.state.childSync;
}

function recordNativeChildren(item, session) {
  if (item?.type !== 'collabAgentToolCall') return;
  for (const id of item.receiverThreadIds ?? []) {
    if (typeof id !== 'string' || !id || id === session.nativeSessionId) continue;
    const isNew = !session.state.nativeChildren.has(id);
    session.state.nativeChildren.set(id, { title: `Codex · ${item.tool || 'Agent'}`,
      task: item.prompt || '', status: item.status });
    if (isNew) void session.emit({ kind: 'native-subagent', nativeSessionId: id,
      title: `Codex · ${item.tool || 'Agent'}`, task: item.prompt || '', status: 'running', messages: [] });
  }
  void syncNativeChildren(session);
}

function projectNotification(message, session, emit) {
  recordNative(manifest.id, message);
  const { method, params = {} } = message ?? {};
  const nativeRef = {
    sessionId: session.nativeSessionId,
    ...(params.turnId || params.turn?.id ? { turnId: params.turnId ?? params.turn.id } : {}),
    ...(params.itemId || params.item?.id ? { itemId: params.itemId ?? params.item.id } : {}),
  };
  switch (method) {
    case 'turn/started':
      session.state.nativeTurnId = params.turn?.id;
      break;
    case 'item/agentMessage/delta':
      session.state.itemText.set(params.itemId, (session.state.itemText.get(params.itemId) ?? '') + params.delta);
      emit({ kind: 'text-delta', text: params.delta, nativeRef });
      break;
    case 'item/reasoning/summaryTextDelta':
    case 'item/reasoning/textDelta':
      session.state.reasoningItems.add(params.itemId);
      emit({ kind: 'thinking-delta', text: params.delta, nativeRef });
      break;
    case 'turn/plan/updated':
      emit({ kind: 'plan', entries: (params.plan ?? []).map((entry) => ({
        text: entry.step ?? entry.text ?? '', status: entry.status,
      })), nativeRef });
      break;
    case 'item/started': {
      const item = params.item;
      recordNativeChildren(item, session);
      if (['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall', 'webSearch', 'imageView', 'imageGeneration', 'subAgentActivity'].includes(item?.type)) {
        emitTool(item, session, emit, 'running');
      }
      break;
    }
    case 'item/commandExecution/outputDelta': {
      const output = (session.state.toolOutput.get(params.itemId) ?? '') + (params.delta ?? '');
      session.state.toolOutput.set(params.itemId, output.slice(-MAX_TOOL_TEXT));
      emit({ kind: 'tool', toolCallId: params.itemId, state: 'running', output: session.state.toolOutput.get(params.itemId), nativeRef });
      break;
    }
    case 'item/fileChange/patchUpdated':
      emit({ kind: 'file-change', source: 'native', changes: nativeChanges({ id: params.itemId, status: 'inProgress', changes: params.changes }), nativeRef });
      break;
    case 'item/completed': {
      const item = params.item;
      recordNativeChildren(item, session);
      if (item?.type === 'agentMessage' && !session.state.itemText.has(item.id) && item.text) {
        emit({ kind: 'text-delta', text: item.text, nativeRef });
      } else if (item?.type === 'reasoning' && Array.isArray(item.summary) && item.summary.length) {
        // Older app-server versions may send only the completed reasoning item.
        if (!session.state.reasoningItems.has(item.id)) emit({ kind: 'thinking-delta', text: item.summary.join('\n'), nativeRef });
      } else if (item?.type === 'fileChange') {
        emitTool(item, session, emit, toolState(item));
        emit({ kind: 'file-change', source: 'native', changes: nativeChanges(item, true), nativeRef });
      } else if (item?.type === 'contextCompaction') {
        emit({ kind: 'compaction', state: 'completed', outcome: 'succeeded', nativeRef });
        session.state.compaction?.resolve();
      } else if (item && !['userMessage', 'agentMessage', 'reasoning', 'plan', 'contextCompaction', 'hookPrompt'].includes(item.type)) {
        emitTool(item, session, emit, toolState(item));
      }
      session.state.toolOutput.delete(item?.id);
      break;
    }
    case 'thread/tokenUsage/updated': {
      const usage = usageView(params.tokenUsage);
      if (usage) {
        session.state.usage = usage;
        emit({ kind: 'usage', usage, nativeRef });
      }
      break;
    }
    case 'thread/compacted':
      emit({ kind: 'compaction', state: 'completed', outcome: 'succeeded', nativeRef });
      session.state.compaction?.resolve();
      break;
    case 'warning':
    case 'configWarning':
      emit({ kind: 'notice', level: 'warning', text: params.message, nativeRef });
      break;
    case 'error': {
      // Codex 原生 CodexErrorInfo 随错误透传：分类与桌面原生错误 UX 都以它为准
      const codexErrorInfo = codexErrorInfoKey(params.error?.codexErrorInfo);
      if (!params.willRetry) emit({ kind: 'error', message: params.error?.message ?? 'Codex 回合失败', ...(codexErrorInfo ? { codexErrorInfo } : {}), nativeRef });
      else emit({ kind: 'status', text: `Codex 正在重试：${params.error?.message ?? '请求失败'}`, nativeRef });
      break;
    }
    case 'turn/completed': {
      const turn = params.turn ?? {};
      if (turn.usage || params.usage) {
        const u = turn.usage || params.usage;
        session.state.usage = {
          inputTokens: u.inputTokens ?? u.input_tokens,
          outputTokens: u.outputTokens ?? u.output_tokens,
          cachedInputTokens: u.cachedInputTokens ?? u.cache_read_tokens,
          totalTokens: u.totalTokens ?? u.total_tokens,
        };
        emit({ kind: 'usage', usage: session.state.usage, nativeRef: { ...nativeRef, checkpointId: turn.id } });
      }
      if (session.state.compaction) {
        session.state.compaction.turnId = turn.id;
        session.state.lastCompactionTurnId = turn.id;
        if (turn.status === 'failed') session.state.compaction.reject(new Error(turn.error?.message ?? 'Codex 压缩失败'));
        else session.state.compaction.resolve();
        break;
      }
      // 忽略迟到的旧回合/已取消回合/已结算压缩回合的 turn/completed，防止误杀新发起的 Turn 2
      if (session.state.startingTurn) break;
      if (turn.id && session.state.lastCompactionTurnId === turn.id) {
        session.state.lastCompactionTurnId = null;
        break;
      }
      if (turn.id && session.state.cancelledTurnIds?.has(turn.id)) {
        session.state.cancelledTurnIds.delete(turn.id);
        break;
      }
      if (session.state.nativeTurnId && turn.id && turn.id !== session.state.nativeTurnId) break;
      const failed = turn.status === 'failed';
      if (failed) emit({ kind: 'error', message: turn.error?.message ?? 'Codex 回合失败', ...(codexErrorInfoKey(turn.error?.codexErrorInfo) ? { codexErrorInfo: codexErrorInfoKey(turn.error?.codexErrorInfo) } : {}), nativeRef: { ...nativeRef, checkpointId: turn.id } });
      else emit({
        kind: 'completed', finalAnswer: turn.status === 'completed',
        stopReason: turn.status === 'interrupted' ? 'cancelled' : 'completed',
        nativeRef: { ...nativeRef, checkpointId: turn.id },
      });
      const pending = session.state.turn;
      session.state.turn = null;
      session.state.nativeTurnId = null;
      if (failed) pending?.reject(new Error(turn.error?.message ?? 'Codex 回合失败'));
      else pending?.resolve();
      break;
    }
    default:
      break;
  }
}

function approvalOptions(method, params) {
  if (method === 'item/permissions/requestApproval') {
    return [
      { id: 'accept', label: '允许本轮' },
      { id: 'acceptForSession', label: '本会话允许' },
      { id: 'decline', label: '拒绝', kind: 'reject' },
    ];
  }
  const available = params.availableDecisions ?? ['accept', 'acceptForSession', 'decline'];
  const labels = { accept: '允许', acceptForSession: '本会话允许', decline: '拒绝', cancel: '取消' };
  return available.filter((value) => typeof value === 'string').map((id) => ({ id, label: labels[id] ?? id, ...(id === 'decline' || id === 'cancel' ? { kind: 'reject' } : {}) }));
}

function queueRequest(message, session, emit) {
  const { method, params = {}, id } = message;
  if (method === 'mcpServer/elicitation/request') {
    const requestId = `codex-${id}`;
    return new Promise(resolve => {
      session.pendingApprovals.set(requestId, { method, resolve, params });
      const form = params.mode === 'form' && Object.keys(params.requestedSchema?.properties ?? {}).length > 0;
      emit({ kind: 'approval', requestId, method: form ? 'input' : 'select',
        title: `Codex MCP · ${params.serverName}`, message: [params.message, params.url, form ? JSON.stringify(params.requestedSchema) : ''].filter(Boolean).join('\n'),
        ...(form ? { placeholder: '按原生请求填写 JSON；取消可拒绝' } : { options: [{ id: 'accept', label: '允许' }, { id: 'decline', label: '拒绝', kind: 'reject' }] }),
        nativeRef: { sessionId: session.nativeSessionId, turnId: params.turnId ?? undefined, interactionId: String(id) } });
    });
  }
  if (method === 'item/tool/requestUserInput') {
    const questions = params.questions ?? [];
    return new Promise((resolve) => {
      const group = { method, resolve, answers: {}, remaining: new Set() };
      for (const question of questions) {
        const requestId = `codex-${id}-${question.id}`;
        group.remaining.add(requestId);
        session.pendingApprovals.set(requestId, { group, question });
        emit({
          kind: 'approval', requestId, method: question.options?.length ? 'select' : 'input',
          title: question.header || 'Codex 提问', message: question.question,
          options: (question.options ?? []).map((option) => ({ id: option.label, label: option.label })),
          placeholder: question.isSecret ? '请输入（内容将发送给 Codex）' : '请输入…',
          nativeRef: { sessionId: session.nativeSessionId, turnId: params.turnId, itemId: params.itemId, interactionId: String(id) },
        });
      }
      if (!questions.length) resolve({ answers: {} });
    });
  }

  if (method.endsWith('/requestApproval') || method.includes('requestApproval')) {
    const requestId = `codex-${id}`;
    return new Promise((resolve) => {
      session.pendingApprovals.set(requestId, { method, resolve, params });
      const title = method.includes('commandExecution') ? 'Codex 请求运行命令'
        : method.includes('fileChange') ? 'Codex 请求修改文件'
        : (method.includes('mcp') || method.includes('tool')) ? `Codex 请求调用工具 · ${params.tool ?? params.toolName ?? params.serverName ?? 'MCP'}`
        : 'Codex 请求权限审批';
      const messageText = params.reason ?? params.command ?? params.tool ?? (params.grantRoot ? `允许写入 ${params.grantRoot}` : text(params.permissions));
      emit({
        kind: 'approval', requestId, title, message: messageText,
        options: approvalOptions(method, params),
        nativeRef: { sessionId: session.nativeSessionId, turnId: params.turnId, itemId: params.itemId, interactionId: String(id) },
      });
    });
  }
  throw new Error(`Harness Mix 暂不处理 Codex 请求：${method}`);
}

function attachSession(host, nativeSessionId, { emit, diagnostic, model, effort, cwd } = {}) {
  const session = {
    host, nativeSessionId, model, cwd, emit,
    pendingApprovals: new Map(),
    state: {
      turn: null, compaction: null, nativeTurnId: null, startingTurn: false, closed: false,
      lastCompactionTurnId: null, cancelledTurnIds: new Set(), usage: undefined, effort,
      itemText: new Map(), reasoningItems: new Set(), toolOutput: new Map(), nativeChildren: new Map(), childSync: null,
    },
  };
  session.unwatch = host.watch(nativeSessionId, {
    onEvent: (message) => projectNotification(message, session, emit),
    onRequest: (message) => queueRequest(message, session, emit),
    onExit: (error) => {
      diagnostic?.(error.message);
      session.state.closed = true;
      session.state.startingTurn = false;
      session.state.nativeTurnId = null;
      session.state.turn?.reject(error);
      session.state.turn = null;
      session.state.compaction?.reject(error);
      session.state.compaction = null;
      for (const pending of session.pendingApprovals.values()) pending.resolve?.(pending.method === 'mcpServer/elicitation/request' ? { action: 'cancel', content: null } : { decision: 'cancel' });
      session.pendingApprovals.clear();
    },
  });
  session.childPoll = setInterval(() => {
    if ([...session.state.nativeChildren.values()].some(child => child.nativeStatus !== 'success' && child.nativeStatus !== 'failed')) void syncNativeChildren(session);
  }, 2000);
  session.childPoll.unref?.();
  return session;
}

// 官方 app-server 的两种权限序列化（实测 26.9.x）：
// thread/start 与 thread/resume 的 sandbox 只接受 kebab-case 纯字符串；
// turn/start 的 sandboxPolicy 接受 camelCase type 的对象；approvalsReviewer 枚举有限定。
const SANDBOX_TO_KEBAB = { dangerFullAccess: 'danger-full-access', readOnly: 'read-only', workspaceWrite: 'workspace-write', 'danger-full-access': 'danger-full-access', 'read-only': 'read-only', 'workspace-write': 'workspace-write' };
const SANDBOX_TO_CAMEL = { dangerFullAccess: 'dangerFullAccess', readOnly: 'readOnly', workspaceWrite: 'workspaceWrite', externalSandbox: 'externalSandbox', 'danger-full-access': 'dangerFullAccess', 'read-only': 'readOnly', 'workspace-write': 'workspaceWrite' };
const REVIEWER_TO_WIRE = { user: 'user', auto_review: 'auto_review', guardian_subagent: 'guardian_subagent', guardian: 'guardian_subagent' };

function sandboxToKebabString(sandbox) {
  if (sandbox == null) return null;
  const raw = typeof sandbox === 'string' ? sandbox : sandbox.type;
  return SANDBOX_TO_KEBAB[raw] ?? null;
}

function sandboxPolicyToCamelObject(sandbox) {
  if (!sandbox || typeof sandbox !== 'object') return null;
  const type = SANDBOX_TO_CAMEL[sandbox.type];
  return type ? { ...sandbox, type } : null;
}

function reviewerToWire(reviewer) {
  return typeof reviewer === 'string' ? REVIEWER_TO_WIRE[reviewer] ?? null : null;
}

const APP_SERVER_BUSY = /^Agent is already processing(?:\.|$)/i;
// busy 重试总预算：覆盖同线程 queue-start 的瞬时清槽，也覆盖共享 app-server 上
// 另一线程的短 turn（部分版本按进程串行 turn）；长 turn 仍会超预算失败并如实报错
const BUSY_RETRY_BUDGET_MS = 20_000;

async function startTurnAfterNativeSettlement(host, params) {
  // A queue-start can arrive immediately after turn/completed, while app-server is still
  // clearing its active-turn slot. Keep the same logical Core turn and retry only this
  // narrow transient; other errors must remain visible and must never be duplicated.
  const deadline = Date.now() + BUSY_RETRY_BUDGET_MS;
  for (let delay = 25; ; delay = Math.min(delay * 2, 2_000)) {
    try {
      return await host.request('turn/start', params);
    } catch (error) {
      if (!APP_SERVER_BUSY.test(String(error?.message ?? error)) || Date.now() + delay > deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

function threadOptions(thread) {
  // turnPermissions 来自 Desktop 权限菜单（thread/settings/update 或 thread/start 参数），
  // 转发给原生 app-server 让显示选择与实际生效一致；permissions 优先级高于旧 permissionMode 档案
  const perms = thread.options?.turnPermissions ?? {};
  const sandbox = sandboxToKebabString(perms.sandboxPolicy);
  const approvalsReviewer = reviewerToWire(perms.approvalsReviewer);
  return {
    cwd: thread.cwd,
    ...(thread.options?.model?.id ? { model: thread.options.model.id } : {}),
    ...(perms.approvalPolicy ? { approvalPolicy: perms.approvalPolicy } : {}),
    ...(approvalsReviewer ? { approvalsReviewer } : {}),
    ...(sandbox ? { sandbox } : {}),
    ...(perms.permissions ? { permissions: perms.permissions } : {}),
    ...(thread.options?.permissionMode && thread.options.permissionMode !== 'default' && !perms.permissions
      ? { permissions: permissionModeNativeId(thread.options.permissionMode) }
      : {}),
  };
}

function create() {
  return {
    manifest,

    async inspect() {
      const result = await new Promise((resolve) => {
        const executable = process.env.HARNESS_MIX_CODEX_EXECUTABLE || process.env.HARNESSMIX_STOCK_CODEX_PATH;
        const { command, args } = executable ? { command: executable, args: ['--version'] } : cliSpawn('codex', ['--version']);
        execFile(command, args, { windowsHide: true }, (error, stdout) => resolve({ error, stdout }));
      });
      return result.error
        ? { available: false, detail: '未找到 Codex CLI（npm i -g @openai/codex）' }
        : { available: true, detail: String(result.stdout).trim() };
    },

    async open({ thread, emit, diagnostic, collaboration, managedMcp = [] }) {
      const host = await CodexAppServer.acquire(diagnostic, thread.options?.codexHome);
      try {
        const servers = require('./managed-mcp').namedServers(managedMcp, collaboration);
        const options = { ...threadOptions(thread), ...(Object.keys(servers).length ? { config: Object.fromEntries(Object.entries(servers).map(([name, value]) => [`mcp_servers.${name}`, value])) } : {}) };
        let result;
        if (thread.restore) {
          // 旧版 app-server 可能拒绝 resume 上的权限覆盖字段：降级重试不阻塞会话恢复
          try {
            result = await host.request('thread/resume', { threadId: thread.nativeSessionId, ...options });
          } catch (error) {
            const { approvalPolicy, approvalsReviewer, sandbox, ...fallback } = options;
            if (approvalPolicy === undefined && sandbox === undefined && approvalsReviewer === undefined) throw error;
            result = await host.request('thread/resume', { threadId: thread.nativeSessionId, ...fallback });
          }
        } else {
          result = await host.request('thread/start', options);
        }
        const model = { id: result.model, name: result.model, provider: result.modelProvider ?? 'openai' };
        const session = attachSession(host, result.thread.id, { emit, diagnostic, model, effort: result.reasoningEffort, cwd: thread.cwd });
        if (thread.options?.thinking && thread.options.thinking !== session.state.effort) {
          await host.request('thread/settings/update', { threadId: result.thread.id, effort: thread.options.thinking });
          session.state.effort = thread.options.thinking;
        }
        session.turnPermissions = thread.options?.turnPermissions ?? null;
        session.collaborationEnabled = !!collaboration;
        emit({ kind: 'session', nativeSessionId: result.thread.id, model });
        return session;
      } catch (error) {
        host.release();
        throw error;
      }
    },

    async send(session, prompt, _hooks, attachments) {
      if (session.state.turn) throw new Error('Codex 当前回合尚未结束');
      session.state.itemText.clear();
      session.state.reasoningItems.clear();
      session.state.startingTurn = true;
      const settled = new Promise((resolve, reject) => { session.state.turn = { resolve, reject }; });
      try {
        // UserInput 原生项：text + image（data URL）；文本附件由 Host 内联进 prompt
        const input = [
          ...(prompt ? [{ type: 'text', text: prompt }] : []),
          ...(attachments?.images ?? []).map((a) => ({ type: 'image', url: `data:${a.mime};base64,${a.data}` })),
        ];
        // 回合级权限覆盖优先于线程级（Desktop 每个回合都可能推送最新选择）
        const perms = attachments?.turnPermissions ?? session.turnPermissions ?? {};
        const sandboxPolicy = sandboxPolicyToCamelObject(perms.sandboxPolicy);
        const approvalsReviewer = reviewerToWire(perms.approvalsReviewer);
        const result = await startTurnAfterNativeSettlement(session.host, {
          threadId: session.nativeSessionId,
          input,
          ...(session.model?.id ? { model: session.model.id } : {}),
          ...(session.state.effort ? { effort: session.state.effort } : {}),
          ...(perms.approvalPolicy ? { approvalPolicy: perms.approvalPolicy } : {}),
          ...(approvalsReviewer ? { approvalsReviewer } : {}),
          ...(sandboxPolicy ? { sandboxPolicy } : {}),
        });
        session.state.nativeTurnId = result.turn.id;
        session.state.startingTurn = false;
      } catch (error) {
        session.state.startingTurn = false;
        session.state.turn = null;
        throw error;
      }
      return settled;
    },

    async cancel(session) {
      // 三类原生请求各有 wire 形状（与 close() 对齐）；requestUserInput 条目没有自身 resolve，
      // 只能经由 group 结算，直接调 pending.resolve 会 TypeError 并吞掉后续的 interrupt
      for (const pending of session.pendingApprovals?.values() ?? []) {
        if (pending.group) pending.group.resolve({ answers: pending.group.answers });
        else if (pending.method === 'mcpServer/elicitation/request') pending.resolve({ action: 'cancel', content: null });
        else if (pending.method === 'item/permissions/requestApproval') pending.resolve({ permissions: {}, scope: 'turn' });
        else pending.resolve({ decision: 'decline' });
      }
      session.pendingApprovals?.clear();
      const interruptingTurnId = session.state.nativeTurnId;
      if (interruptingTurnId) {
        session.state.cancelledTurnIds ??= new Set();
        session.state.cancelledTurnIds.add(interruptingTurnId);
        session.state.nativeTurnId = null;
        if (!session.host.closed && !session.state.closed) {
          await Promise.race([
            session.host.request('turn/interrupt', { threadId: session.nativeSessionId, turnId: interruptingTurnId }).catch(() => {}),
            new Promise((r) => setTimeout(r, 2_000)),
          ]);
        }
      }
      session.state.startingTurn = false;
      // turn/start 往返期间 nativeTurnId 还没写入，此时取消也必须结算本地回合，否则线程被永久卡住
      if (session.state.turn) {
        session.state.turn.resolve();
        session.state.turn = null;
      }
    },

    async respond(session, requestId, response) {
      const pending = session.pendingApprovals.get(requestId);
      if (!pending) throw new Error('Codex 原生请求已经结束');
      if (pending.method === 'mcpServer/elicitation/request') {
        // fail-closed：form 模式的合法应答只带 value，value 存在视为显式应答；
        // optionId/confirmed/value 全缺的未知形态一律 decline，绝不缺省放行
        const action = response?.cancelled ? 'cancel'
          : response?.optionId ?? ((response?.confirmed === true || typeof response?.value === 'string') ? 'accept' : 'decline');
        if (!['accept', 'decline', 'cancel'].includes(action)) throw new Error('Invalid MCP elicitation response');
        let content = null;
        if (action === 'accept' && pending.params.mode === 'form') {
          try {
            content = response?.value ? JSON.parse(response.value) : {};
            require('zod').z.fromJSONSchema(pending.params.requestedSchema).parse(content);
          } catch (error) {
            // 表单载荷解析/校验失败必须应答 decline 结算请求，否则原生侧永久悬挂
            session.pendingApprovals.delete(requestId);
            pending.resolve({ action: 'decline', content: null });
            session.diagnostic?.(`MCP elicitation form payload invalid, declined: ${error.message}`);
            return;
          }
        }
        session.pendingApprovals.delete(requestId);
        pending.resolve({ action, content });
        return;
      }
      session.pendingApprovals.delete(requestId);
      if (pending.group) {
        const answer = response?.cancelled ? [] : [String(response?.optionId ?? response?.value ?? '')];
        pending.group.answers[pending.question.id] = { answers: answer };
        pending.group.remaining.delete(requestId);
        if (!pending.group.remaining.size) pending.group.resolve({ answers: pending.group.answers });
        return;
      }
      // fail-closed：Desktop 审批应答恒带布尔 confirmed；显式 accept 才放行，
      // optionId/confirmed 双缺的未知形态一律 decline
      const decision = response?.cancelled ? 'cancel' : response?.optionId ?? (response?.confirmed === true ? 'accept' : 'decline');
      if (pending.method === 'item/permissions/requestApproval') {
        const requested = pending.params.permissions ?? {};
        pending.resolve({
          permissions: ['accept', 'acceptForSession'].includes(decision)
            ? { ...(requested.network ? { network: requested.network } : {}), ...(requested.fileSystem ? { fileSystem: requested.fileSystem } : {}) }
            : {},
          scope: decision === 'acceptForSession' ? 'session' : 'turn',
        });
      } else pending.resolve({ decision });
    },

    // 原生 app-server 的 skills/list 即斜杠命令目录（/<skill-name> 触发插入）；
    // 旧版 app-server 无该 RPC 时回落静态目录。无会话（session==null）不拉起进程。
    async listCommands(session) {
      const base = [{ id: 'compact', label: '压缩上下文', description: '由 Codex 原生 app-server 压缩当前 Thread', action: 'execute' }];
      if (!session) return base;
      try {
        const rows = await listAll(session.host, 'skills/list', { cwds: [session.cwd] });
        const seen = new Set(['compact']);
        const skills = [];
        for (const row of rows) {
          for (const skill of row?.skills ?? []) {
            if (skill?.enabled === false) continue;
            const id = slugifySkillId(skill.name);
            if (!id || seen.has(id)) continue;
            seen.add(id);
            skills.push({
              id,
              label: '/' + (skill.interface?.displayName || skill.name),
              description: `${String(skill.shortDescription || skill.description || '').slice(0, 512)}（Codex 技能·${skill.scope || 'user'}）`,
              action: 'insert',
              text: '/' + id + ' ',
            });
          }
        }
        return [...base, ...skills];
      } catch { return base; }
    },

    async executeCommand(session, id, { emit }) {
      if (id !== 'compact') throw new Error('未知 Codex 指令');
      if (session.state.compaction) throw new Error('Codex 正在压缩上下文');
      const completed = new Promise((resolve, reject) => { session.state.compaction = { resolve, reject }; });
      try {
        await session.host.request('thread/compact/start', { threadId: session.nativeSessionId });
        await completed;
        const turnId = session.state.compaction?.turnId ?? session.state.nativeTurnId;
        session.state.compaction = null;
        session.state.nativeTurnId = null;
        const nativeRef = { sessionId: session.nativeSessionId, ...(turnId ? { turnId, checkpointId: turnId } : {}) };
        emit({ kind: 'text-delta', text: '上下文已由 Codex 压缩。', nativeRef });
        emit({ kind: 'completed', finalAnswer: true, nativeRef });
      } catch (error) {
        session.state.compaction = null;
        throw error;
      }
    },

    async describe() {
      const host = await CodexAppServer.acquire();
      try {
        const [rawModels, profiles] = await Promise.all([
          listAll(host, 'model/list', { includeHidden: false }),
          listAll(host, 'permissionProfile/list').catch(() => []),
        ]);
        const models = rawModels.map(modelView);
        const selected = models.find((model) => model.isDefault) ?? models[0];
        return {
          models,
          thinkingLevels: selected?.efforts ?? [],
          permissionModes: [
            { id: 'default', label: '原生默认', description: '使用 Codex 当前配置的权限策略' },
            ...profiles.filter((profile) => profile.allowed).map((profile) => {
              const transportId = permissionModeTransportId(profile.id);
              return transportId === undefined ? null : { id: transportId, label: PERMISSION_PROFILE_LABELS.get(profile.id) ?? profile.id, description: profile.description };
            }).filter(Boolean),
          ],
        };
      } finally { host.release(); }
    },

    async describeFor(session) {
      const rawModels = await listAll(session.host, 'model/list', { includeHidden: false });
      const models = rawModels.map(modelView);
      const selected = models.find((model) => model.id === session.model?.id) ?? models.find((model) => model.isDefault) ?? models[0];
      const profiles = await listAll(session.host, 'permissionProfile/list', { cwd: session.cwd }).catch(() => []);
      return {
        models,
        thinkingLevels: selected?.efforts ?? [],
        permissionModes: [
          { id: 'default', label: '原生默认', description: '使用 Codex 当前配置的权限策略' },
          ...profiles.filter((profile) => profile.allowed).map((profile) => {
            const transportId = permissionModeTransportId(profile.id);
            return transportId === undefined ? null : { id: transportId, label: PERMISSION_PROFILE_LABELS.get(profile.id) ?? profile.id, description: profile.description };
          }).filter(Boolean),
        ],
      };
    },

    async listModelsFor(session) {
      return (await listAll(session.host, 'model/list', { includeHidden: false })).map(modelView);
    },

    async setModel(session, model) {
      await session.host.request('thread/settings/update', { threadId: session.nativeSessionId, model: model.id });
      session.model = { id: model.id, name: model.name ?? model.id, provider: model.provider ?? 'openai' };
      return session.model;
    },

    async setThinkingLevel(session, level) {
      await session.host.request('thread/settings/update', { threadId: session.nativeSessionId, effort: level });
      session.state.effort = level;
    },

    async setPermissionMode(session, mode) {
      await session.host.request('thread/settings/update', { threadId: session.nativeSessionId, permissions: mode === 'default' ? null : permissionModeNativeId(mode) });
    },

    async getContextUsage(session) { return session.state.usage; },

    async fork(source, { emit, diagnostic, message }) {
      const lastTurnId = message?.coreTurn?.nativeTurnRef?.turnId ?? message?.coreTurn?.nativeTurnRef?.checkpointId;
      if (message && !lastTurnId) throw new Error('这条回复缺少 Codex 原生 Turn ID，无法精确分支');
      const host = await CodexAppServer.acquire(diagnostic, source.options?.codexHome);
      try {
        const result = await host.request('thread/fork', {
          threadId: source.nativeSessionId,
          ...(lastTurnId ? { lastTurnId } : {}),
          cwd: source.cwd,
          ...(source.model?.id ? { model: source.model.id } : {}),
        });
        const model = { id: result.model, name: result.model, provider: result.modelProvider ?? 'openai' };
        return { session: attachSession(host, result.thread.id, { emit, diagnostic, model, effort: result.reasoningEffort, cwd: source.cwd }) };
      } catch (error) {
        host.release();
        throw error;
      }
    },

    async close(session) {
      clearInterval(session.childPoll);
      session.unwatch?.();
      if (session.state.nativeTurnId && !session.host.closed && !session.state.closed) {
        await session.host.request('turn/interrupt', { threadId: session.nativeSessionId, turnId: session.state.nativeTurnId }).catch(() => {});
      }
      for (const pending of session.pendingApprovals.values()) {
        if (pending.group) pending.group.resolve({ answers: pending.group.answers });
        else if (pending.method === 'mcpServer/elicitation/request') pending.resolve({ action: 'cancel', content: null });
        else if (pending.method === 'item/permissions/requestApproval') pending.resolve({ permissions: {}, scope: 'turn' });
        else pending.resolve({ decision: 'cancel' });
      }
      session.pendingApprovals.clear();
      session.state.compaction?.reject(new Error('Codex 会话已关闭'));
      session.state.compaction = null;
      session.host.release();
    },
  };
}

// Global discovery: ~/.agents/skills is the recommended location; $CODEX_HOME/skills
// (~/.codex/skills) is deprecated upstream but still loaded for backwards compatibility.
// https://developers.openai.com/codex/skills
manifest.integrations = { mcp: true, skills: {
  global: ['.agents/skills', '.codex/skills'],
  project: ['.agents/skills'],
  overrides: { '.codex/skills': { env: 'CODEX_HOME', suffix: 'skills' } },
} };
module.exports = { manifest, create, projectNotification, queueRequest, usageView, modelView, startTurnAfterNativeSettlement, permissionModeTransportId, permissionModeNativeId };
