'use strict';

// Pure projection helpers converting ProtocolCore items/turns into the Codex
// Desktop app-server wire format, plus canonical ACP tool classification.

const { diff } = require('../workspace/diff');
const { normalizeAcpToolKind } = require('../adapters/transports/acp-taxonomy');

const terminal = status => ['completed', 'cancelled', 'error', 'failed'].includes(status);
const turnStatus = status => ({ cancelled: 'interrupted', error: 'failed', failed: 'failed', completed: 'completed' }[status] || 'inProgress');

function unifiedBody(change) {
  if (typeof change.diff === 'string' && change.diff.trim()) return change.diff;
  if (typeof change.patch === 'string' && change.patch.trim()) return change.patch;
  const rows = Array.isArray(change.patch?.rows) ? change.patch.rows
    : (typeof change.before === 'string' || typeof change.after === 'string') ? diff(change.before || '', change.after || '').rows
      : null;
  if (!rows?.length) return '';
  const removed = rows.filter(row => row.kind !== 'add').length;
  const added = rows.filter(row => row.kind !== 'remove').length;
  const hunk = `@@ -${removed ? `1,${removed}` : '0,0'} +${added ? `1,${added}` : '0,0'} @@`;
  return [hunk, ...rows.map(row => (row.kind === 'add' ? '+' : row.kind === 'remove' ? '-' : ' ') + row.text)].join('\n');
}

function unifiedDiff(change, kindType) {
  const body = unifiedBody(change);
  if (/^diff --git /m.test(body)) return body;
  const file = change.path || change.file || '';
  const headers = kindType === 'add' ? ['--- /dev/null', `+++ b/${file}`]
    : kindType === 'delete' ? [`--- a/${file}`, '+++ /dev/null']
      : [`--- a/${file}`, `+++ b/${file}`];
  return [`diff --git a/${file} b/${file}`, ...(/^---\s/m.test(body) ? [] : headers), body].filter(Boolean).join('\n');
}

const SHELL_TOOL_TITLE = /bash|shell|terminal|console|exec|powershell|pwsh|\bcmd\b|command|命令|终端/i;

function shellCommandText(item) {
  if (!SHELL_TOOL_TITLE.test(String(item.title || ''))) return null;
  const input = item.input;
  if (typeof input !== 'string' || !input.trim()) return String(item.title || 'command');
  try {
    const parsed = JSON.parse(input);
    if (parsed && typeof parsed === 'object') {
      const cmd = parsed.command ?? parsed.cmd ?? parsed.script ?? parsed.input;
      if (typeof cmd === 'string' && cmd.trim()) return cmd;
    }
  } catch { /* non-JSON input */ }
  return input;
}

function classifyCommandAction(command) {
  if (/["'`|;&<>()[\]{}$]/.test(command)) return { type: 'unknown', command };
  const tokens = command.trim().split(/\s+/).filter(Boolean);
  const exe = (tokens[0] || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/\.exe$/, '');
  const args = tokens.slice(1).filter(t => !t.startsWith('-'));
  if (['cat', 'head', 'tail', 'type', 'get-content', 'more'].includes(exe) && args.length === 1) {
    return { type: 'read', command, name: args[0].split(/[\\/]/).pop(), path: args[0] };
  }
  if (['rg', 'grep', 'egrep', 'fgrep', 'findstr'].includes(exe) && args.length >= 1) {
    return { type: 'search', command, query: args[0] };
  }
  if (['ls', 'dir', 'tree'].includes(exe)) {
    return { type: 'listFiles', command, ...(args[0] ? { path: args[0] } : {}) };
  }
  return { type: 'unknown', command };
}

function pickTurnPermissions(params = {}) {
  const picked = {};
  if (typeof params.approvalPolicy === 'string') picked.approvalPolicy = params.approvalPolicy;
  if (typeof params.approvalsReviewer === 'string') picked.approvalsReviewer = params.approvalsReviewer;
  const sandbox = params.sandboxPolicy ?? params.sandbox;
  if (sandbox && typeof sandbox === 'object') picked.sandboxPolicy = sandbox;
  if (typeof params.permissions === 'string') picked.permissions = params.permissions;
  return Object.keys(picked).length ? picked : null;
}

function agentMessagePhase(phase) {
  if (phase === 'progress' || phase === 'commentary') return 'commentary';
  if (phase === 'final' || phase === 'final_answer' || phase == null) return 'final_answer';
  return phase;
}

function projectItem(item) {
  const base = { id: item.id };
  if (item.type === 'user_message') {
    return {
      ...base,
      type: 'userMessage',
      content: [
        { type: 'text', text: item.content || '', text_elements: [] },
        ...(item.attachments || []).filter(a => a.kind === 'image').map(a => (a.data
          ? { type: 'image', url: `data:${a.mime || 'image/png'};base64,${a.data}` }
          : a.path ? { type: 'localImage', path: a.path } : { type: 'text', text: `[图片：${a.name}]`, text_elements: [] })),
      ],
    };
  }
  if (item.type === 'agent_message' || item.type === 'notice') {
    return { ...base, type: 'agentMessage', text: item.content || '', phase: agentMessagePhase(item.phase) };
  }
  if (item.type === 'reasoning') {
    return { ...base, type: 'reasoning', summary: [item.content || ''], content: [] };
  }
  if (item.type === 'tool_call' && item.collaboration) {
    const job = item.collaboration;
    const status = ({ completed: 'completed', failed: 'errored', cancelled: 'interrupted', interrupted: 'interrupted' })[job.status] || 'running';
    return {
      ...base,
      type: 'collabAgentToolCall',
      tool: job.operation || 'spawnAgent',
      status: terminal(item.status) ? (item.state === 'error' ? 'failed' : 'completed') : 'inProgress',
      senderThreadId: job.parent_thread_id,
      receiverThreadIds: job.child_thread_id ? [job.child_thread_id] : [],
      prompt: job.task || null,
      model: null,
      reasoningEffort: null,
      childThreadId: job.child_thread_id || null,
      agentType: job.agent_type || null,
      diff: job.diff || null,
      digest: job.digest || null,
      branch: job.branch || job.workspace?.branch || null,
      workspaceMode: job.workspace?.mode || 'shared',
      applied: !!job.appliedDigest || !!job.applied,
      agentsStates: job.child_thread_id ? {
        [job.child_thread_id]: {
          status,
          message: job.attention?.message || job.attention?.title || job.result || job.error || null,
        },
      } : {},
    };
  }
  if (item.type === 'tool_call') {
    const status = terminal(item.status) ? (item.state === 'error' ? 'failed' : 'completed') : 'inProgress';
    const command = shellCommandText(item);
    if (command != null) {
      return {
        ...base,
        type: 'commandExecution',
        command,
        cwd: null,
        status,
        commandActions: [classifyCommandAction(command)],
        aggregatedOutput: item.output ? String(item.output) : null,
        exitCode: null,
        durationMs: terminal(item.status) ? Math.max(0, (item.updatedAt ?? 0) - (item.createdAt ?? 0)) : null,
        processId: null,
      };
    }
    const rawIdTitle = /^(call_)?[0-9a-f][0-9a-f-]{15,}$/i.test(String(item.title));
    const acpKind = item.acpKind || normalizeAcpToolKind(item.toolKind, item.title);
    return {
      ...base,
      type: 'dynamicToolCall',
      namespace: 'harness-mix',
      tool: rawIdTitle ? 'tool' : (item.title || 'tool'),
      acpKind,
      arguments: item.input || {},
      contentItems: item.output ? [{ type: 'inputText', text: String(item.output) }] : null,
      status,
      success: terminal(item.status) ? item.state !== 'error' : null,
    };
  }
  if (item.type === 'file_change') {
    return {
      ...base,
      type: 'fileChange',
      status: terminal(item.status) ? 'completed' : 'inProgress',
      changes: (item.changes || [item]).map(change => {
        const kind = change.changeType === 'deleted' ? { type: 'delete' } : change.changeType === 'added' ? { type: 'add' } : { type: 'update', move_path: null };
        return { path: change.path || change.file || '', kind, diff: unifiedDiff(change, kind.type) };
      }),
    };
  }
  if (item.type === 'context_compaction' || item.type === 'contextCompaction') {
    return { ...base, type: 'contextCompaction' };
  }
  if (item.type === 'verification_report') {
    const report = item.report ?? {};
    const failed = report.status === 'failed';
    return {
      ...base,
      type: 'mcpToolCall',
      server: 'harness-mix',
      tool: 'verification_gate',
      arguments: { mode: report.mode ?? 'off' },
      result: { content: [{ type: 'text', text: JSON.stringify(report) }], structuredContent: report },
      status: failed ? 'failed' : 'completed',
      error: failed ? { message: 'Verification gate failed' } : null,
      durationMs: Math.max(0, (report.completedAt ?? 0) - (report.startedAt ?? 0)),
    };
  }
  return null;
}

module.exports = {
  terminal,
  turnStatus,
  unifiedDiff,
  shellCommandText,
  classifyCommandAction,
  pickTurnPermissions,
  agentMessagePhase,
  projectItem,
};
