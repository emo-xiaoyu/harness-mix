'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  clampLoopMaxRounds,
  evaluateLoopCriticVerdict,
  detectExplicitDelegationMode,
  normalizeDelegationPlan,
} = require('../src/main/host/delegation-plan');
const { DelegationBatchController } = require('../src/main/host/delegation-batch');
const { normalizeAcpToolKind, extractToolLocations } = require('../src/main/harness-adapter/acp-taxonomy');
const { createCustomAcpAdapter, CUSTOM_ACP_PRESETS } = require('../src/main/adapters/transports/acp-registry');

async function runTests() {
  // 1. Explicit delegation mode detection
  assert.equal(detectExplicitDelegationMode('请全部并行派发 @claude 和 @dsh'), 'parallel');
  assert.equal(detectExplicitDelegationMode('请串行依次执行 @claude 然后 @dsh'), 'pipeline');
  assert.equal(detectExplicitDelegationMode('先并行让 @claude 和 @dsh 调研，再汇聚给 @antigravity 总结'), 'dag');
  assert.equal(detectExplicitDelegationMode('启动对抗审查循环修复，直到通过'), 'loop');
  assert.equal(detectExplicitDelegationMode('帮我看看这段代码'), null);

  // 2. Critic loop verdict evaluation
  assert.equal(clampLoopMaxRounds(undefined), 3);
  assert.equal(clampLoopMaxRounds(99), 5);
  assert.equal(clampLoopMaxRounds(0), 1);
  assert.equal(evaluateLoopCriticVerdict('审查完毕，无阻断问题。\nVERDICT: PASS'), 'pass');
  assert.equal(evaluateLoopCriticVerdict('发现 2 处竞态问题。\nVERDICT: REVISE'), 'revise');
  assert.equal(evaluateLoopCriticVerdict('测试失败，仍存在空指针问题，需要修复'), 'revise');
  assert.equal(evaluateLoopCriticVerdict('全部通过，可以合并'), 'pass');

  // 3. Topology planner: Diamond DAG ([A || B] -> C) + cycle breaking
  const dagPlan = normalizeDelegationPlan('dag', [
    { id: 'backend', agent: 'claude', prompt: 'audit backend', capability: 'readOnly' },
    { id: 'frontend', agent: 'dsh', prompt: 'audit frontend', capability: 'readOnly' },
    { id: 'merge', agent: 'antigravity', prompt: 'synthesize', dependsOn: ['backend', 'frontend'], capability: 'readOnly' },
  ]);
  assert.equal(dagPlan.mode, 'dag');
  assert.equal(dagPlan.stageCount, 2);
  assert.equal(dagPlan.steps[0].stageIndex, 0);
  assert.equal(dagPlan.steps[1].stageIndex, 0);
  assert.equal(dagPlan.steps[2].stageIndex, 1);
  assert.deepEqual(dagPlan.steps[2].dependsOnStepNumbers, [1, 2]);

  const cyclic = normalizeDelegationPlan('dag', [
    { id: 'a', agent: 'claude', prompt: 'step a', dependsOn: ['b'] },
    { id: 'b', agent: 'dsh', prompt: 'step b', dependsOn: ['a'] },
  ]);
  assert.equal(cyclic.steps.length, 2);
  assert.ok(cyclic.steps[0].stageIndex !== cyclic.steps[1].stageIndex, 'cycle must be deterministically broken');

  // 4. Canonical ACP tool taxonomy & declarative custom ACP registry
  assert.equal(normalizeAcpToolKind(null, 'read_file'), 'read');
  assert.equal(normalizeAcpToolKind(null, 'grep_search'), 'search');
  assert.equal(normalizeAcpToolKind(null, 'replace_file_content'), 'edit');
  assert.equal(normalizeAcpToolKind(null, 'run_command'), 'execute');
  assert.equal(normalizeAcpToolKind('fetch', 'custom'), 'fetch');
  assert.deepEqual(extractToolLocations(JSON.stringify({ file_path: 'src/a.js', start_line: 42 })), [{ path: 'src/a.js', line: 42 }]);
  assert.ok(CUSTOM_ACP_PRESETS.length >= 4);
  const customMod = createCustomAcpAdapter({ id: 'my-acp', name: 'My ACP', command: 'my-cli', args: ['--acp'] });
  assert.equal(customMod.manifest.acpProtocolMode, 'custom-acp');
  assert.equal(customMod.manifest.isCustomAcp, true);

  // 5. End-to-end DelegationBatchController (DAG + Critic Loop + Live Drawer Trace + Follow-Up)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-del-batch-'));
  try {
    const events = [];
    const wakePrompts = [];
    const coreTurns = new Map();
    const coreItems = new Map();

    const parentThread = {
      id: 'lead-1',
      cwd: tmpDir,
      harnessId: 'antigravity',
      activeMentions: ['claude', 'dsh', 'antigravity'],
    };

    const runtime = {
      store: { directory: tmpDir },
      threads: [parentThread],
      adapters: new Map([
        ['claude', { manifest: { id: 'claude', name: 'Claude Code' } }],
        ['dsh', { manifest: { id: 'dsh', name: 'DeepSeek Harness' } }],
        ['antigravity', { manifest: { id: 'antigravity', name: 'Antigravity' } }],
      ]),
      status: { claude: { available: true }, dsh: { available: true }, antigravity: { available: true } },
      resolveHarnessId: id => ({ 'claude-code': 'claude', 'deepseek-harness': 'dsh' }[id] || id),
      execution: {
        isRunning: id => id === 'lead-1' && !runtime._leadIdle,
        lastTurn: () => ({ id: 'lead-turn-1' }),
      },
      _leadIdle: false,
      emitCollaboration: (threadId, ev) => events.push({ threadId, ev }),
      send: async (threadId, prompt) => { wakePrompts.push({ threadId, prompt }); },
      core: {
        turns: { turnsForThread: id => coreTurns.get(id) || [] },
        getItemsForTurn: turnId => coreItems.get(turnId) || [],
        getThread: () => ({ usage: { tokens: 1200, contextWindow: 128000 } }),
      },
    };

    let criticCalls = 0;
    const mockCollab = {
      runtime,
      closing: false,
      jobs: new Map(),
      save: async () => {},
      cancel: async job => { job.status = 'cancelled'; },
      run: async (parent, job, prompt) => {
        const childId = job.childId || `child-${job.id.slice(0, 6)}`;
        job.childId = childId;
        if (!runtime.threads.some(t => t.id === childId)) {
          runtime.threads.push({ id: childId, cwd: parent.cwd, harnessId: job.agent, model: { id: `${job.agent}-pro`, name: `${job.agent} Pro` } });
        }
        const turnId = `turn-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
        const prevTurns = coreTurns.get(childId) || [];
        prevTurns.push({ id: turnId, status: 'completed', startedAt: Date.now() - 500, completedAt: Date.now() });
        coreTurns.set(childId, prevTurns);

        let reply = `Done by ${job.agent}: ${prompt.slice(0, 600)}`;
        if (prompt.includes('Critic Loop Requirement')) {
          criticCalls++;
          reply = criticCalls === 1 ? 'Found minor issue.\nVERDICT: REVISE' : 'All checks pass.\nVERDICT: PASS';
        }
        coreItems.set(turnId, [
          { id: `${turnId}-u`, type: 'user_message', content: prompt },
          { id: `${turnId}-r`, type: 'reasoning', content: `Analyzing with ${job.agent}` },
          { id: `${turnId}-t`, type: 'tool_call', title: 'read_file', input: JSON.stringify({ path: 'src/main/native/protocol.js', line: 10 }), output: 'ok', state: 'completed', status: 'completed' },
          { id: `${turnId}-m`, type: 'agent_message', phase: 'final', content: reply },
        ]);
        job.status = 'completed';
        job.result = reply;
      },
    };

    const controller = new DelegationBatchController(mockCollab);
    await controller.initialize();

    // 5a. Diamond DAG batch
    const started = await controller.startBatch(parentThread, 'lead-1', {
      mode: 'dag',
      summary: 'Diamond Audit',
      rationale: 'Parallel audit then converge',
      tasks: [
        { id: 'p1', agent: 'claude', prompt: 'Audit backend', capability: 'readOnly' },
        { id: 'p2', agent: 'dsh', prompt: 'Audit frontend', capability: 'readOnly' },
        { id: 'm1', agent: 'antigravity', prompt: 'Merge findings', dependsOn: ['p1', 'p2'], capability: 'readOnly' },
      ],
    });
    assert.equal(started.mode, 'dag');
    assert.equal(started.runs.length, 3);
    runtime._leadIdle = true;
    await controller.activeExecutions.get(started.batch_id);

    const inspected = controller.inspectDelegations('lead-1', started.batch_id);
    assert.equal(inspected.batches.length, 1);
    const batch = inspected.batches[0];
    assert.equal(batch.status, 'completed');
    assert.equal(batch.runs[2].result.includes('Upstream Step #1'), true);
    assert.equal(batch.runs[2].result.includes('Upstream Step #2'), true);
    assert.equal(batch.runs[0].trace.steps[0].acpKind, 'read');
    assert.equal(batch.runs[0].trace.steps[0].locations[0].path, 'src/main/native/protocol.js');
    assert.equal(batch.runs[0].trace.thought, 'Analyzing with claude');
    assert.equal(wakePrompts.length, 1);

    // 5b. Direct drawer follow-up on a completed run
    const fu = await controller.followUpDelegation('lead-1', batch.runs[0].runId, 'Check edge case 2');
    assert.equal(fu.accepted, true);
    await mockCollab.jobs.get(controller.batches.get(started.batch_id).runs[0].jobId).done;
    const afterFu = controller.inspectDelegations('lead-1', started.batch_id).batches[0];
    assert.equal(afterFu.runs[0].trace.turns.length, 2);

    // 5c. Critic loop batch (REVISE on round 1 -> PASS on round 2)
    runtime._leadIdle = false;
    const loopStart = await controller.startBatch(parentThread, 'lead-1', {
      mode: 'loop',
      summary: 'Implement & Review Loop',
      max_rounds: 3,
      tasks: [
        { id: 'impl', agent: 'dsh', prompt: 'Implement feature' },
        { id: 'review', agent: 'claude', prompt: 'Review implementation', capability: 'readOnly' },
      ],
    });
    await controller.activeExecutions.get(loopStart.batch_id);
    const loopBatch = controller.inspectDelegations('lead-1', loopStart.batch_id).batches[0];
    assert.equal(loopBatch.status, 'completed');
    assert.equal(loopBatch.currentRound, 2);
    assert.equal(loopBatch.runs[1].loopVerdict, 'pass');
    assert.equal(criticCalls, 2);

    console.log('delegation-plan-test: all assertions passed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
