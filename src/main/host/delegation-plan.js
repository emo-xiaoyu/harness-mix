'use strict';

// Pure topology planner for single-call multi-agent inline delegation.
// Supports parallel fan-out, sequential pipelines, staged fan-out/fan-in DAGs
// (with deterministic cycle-breaking via Kahn's sort), and bounded critic loops.

const DEFAULT_LOOP_MAX_ROUNDS = 3;
const MAX_LOOP_MAX_ROUNDS = 5;

function clampLoopMaxRounds(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_LOOP_MAX_ROUNDS;
  return Math.max(1, Math.min(MAX_LOOP_MAX_ROUNDS, Math.round(raw)));
}

function evaluateLoopCriticVerdict(rawReport) {
  const text = String(rawReport || '').trim();
  if (!text) return 'pass';

  const matches = [
    ...text.matchAll(/\bVERDICT\s*[:：]\s*(PASS|APPROVED|LGTM|REVISE|FAIL|FAILED|REJECT|NEEDS[_\s-]?CHANGES|FIX)\b/gi),
  ];
  if (matches.length > 0) {
    const last = matches[matches.length - 1][1].toUpperCase();
    return ['PASS', 'APPROVED', 'LGTM'].includes(last) ? 'pass' : 'revise';
  }

  const tail = text.slice(-1200);
  const explicitFail = /(审查未通过|评审未通过|验收未通过|测试失败|单测失败|未能通过|需要修复|仍存在.{0,8}问题|请修复以下问题|changes requested|tests? failed|needs revision|do not merge)/i.test(tail);
  const explicitPass = /(审查通过|评审通过|验收通过|全部通过|测试通过|单测通过|无问题|没有发现问题|未发现问题|可以合并|\bLGTM\b|\ball tests? pass(?:ed)?\b|\bno issues found\b|\bapproved\b)/i.test(tail);
  if (explicitFail && !explicitPass) return 'revise';
  if (explicitPass) return 'pass';
  return 'pass';
}

function detectExplicitDelegationMode(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;

  if (/(迭代闭环|对抗审查|循环审查|循环修复|写.{0,8}审.{0,8}循环|回炉修复|交叉互评|多引擎辩论|bounded\s+loop|critic\s+loop|review\s+loop|iterative\s+loop)/i.test(trimmed)) {
    return 'loop';
  }
  if (/(先并后串|先并行.{0,24}(再|然后|最后|汇总|汇聚|合并|总结)|先串后并|先.{0,16}再并行|菱形|阶段汇聚|分阶段.{0,12}(并行|汇聚)|fan[-\s]?out.{0,20}fan[-\s]?in|diamond\s+(?:dag|workflow|convergence|pipeline))/i.test(trimmed)) {
    return 'dag';
  }
  if (/(全部并行|纯并行|并行执行|并行运行|并发执行|同时并行|一起并行|同时执行|同时运行|\bin\s+parallel\b|\brun\s+concurrently\b|\ball\s+parallel\b)/i.test(trimmed)) {
    return 'parallel';
  }
  if (/(严格串行|全部串行|纯串行|串行执行|串行运行|串行|流水线(?:执行|运行|模式|调度|委派)|依次执行|依次|逐个执行|逐个|按顺序|顺序执行|一个接一个|\bsequential(?:ly)?\b|\bin\s+sequence\b|\bone\s+by\s+one\b|\b(?:run|execute|dispatch)\s+(?:as\s+a\s+|in\s+)?pipeline\b)/i.test(trimmed)) {
    return 'pipeline';
  }
  return null;
}

function normalizeDelegationPlan(requestedMode, rawSteps) {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return { mode: requestedMode || 'parallel', steps: [], stageCount: 0 };
  }

  const usedIds = new Set();
  const stepIds = [];
  const aliasToIndex = new Map();

  for (let i = 0; i < rawSteps.length; i++) {
    const step = rawSteps[i];
    const baseCandidate = String(step.id || step.ref || `step-${i + 1}`).trim().replace(/\s+/g, '-');
    let canonical = baseCandidate;
    if (usedIds.has(canonical.toLowerCase())) canonical = `${baseCandidate}-${i + 1}`;
    usedIds.add(canonical.toLowerCase());
    stepIds.push(canonical);

    const registerAlias = alias => {
      const key = String(alias || '').trim().toLowerCase();
      if (key && !aliasToIndex.has(key)) aliasToIndex.set(key, i);
    };
    registerAlias(canonical);
    registerAlias(step.id);
    registerAlias(step.ref);
    registerAlias(`step-${i + 1}`);
    registerAlias(`step_${i + 1}`);
    registerAlias(String(i + 1));
  }

  const hasExplicitDeps = rawSteps.some(
    s => Array.isArray(s.dependsOn) && s.dependsOn.some(d => typeof d === 'string' && d.trim().length > 0),
  );

  const depIndicesPerStep = rawSteps.map(() => []);

  if (requestedMode === 'loop') {
    for (let i = 1; i < rawSteps.length; i++) {
      depIndicesPerStep[i] = [i - 1];
    }
  } else if (hasExplicitDeps || requestedMode === 'dag') {
    for (let i = 0; i < rawSteps.length; i++) {
      const rawDeps = Array.isArray(rawSteps[i].dependsOn) ? rawSteps[i].dependsOn : [];
      const seen = new Set();
      for (const token of rawDeps) {
        if (typeof token !== 'string') continue;
        const target = aliasToIndex.get(token.trim().toLowerCase());
        if (target === undefined || target === i || seen.has(target)) continue;
        seen.add(target);
        depIndicesPerStep[i].push(target);
      }
      depIndicesPerStep[i].sort((a, b) => a - b);
    }

    // Kahn's topological sort with deterministic back-edge cycle breaking
    const inDegree = depIndicesPerStep.map(deps => deps.length);
    const dependents = rawSteps.map(() => []);
    for (let i = 0; i < depIndicesPerStep.length; i++) {
      for (const dep of depIndicesPerStep[i]) dependents[dep].push(i);
    }
    const queue = [];
    for (let i = 0; i < inDegree.length; i++) {
      if (inDegree[i] === 0) queue.push(i);
    }
    const visited = new Set();
    while (visited.size < rawSteps.length) {
      if (queue.length === 0) {
        // Break cycle by picking the lowest-index unvisited node and dropping its unvisited dependencies
        let pick = -1;
        for (let i = 0; i < rawSteps.length; i++) {
          if (!visited.has(i)) { pick = i; break; }
        }
        if (pick === -1) break;
        depIndicesPerStep[pick] = depIndicesPerStep[pick].filter(dep => visited.has(dep));
        inDegree[pick] = 0;
        queue.push(pick);
      }
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const next of dependents[cur]) {
        inDegree[next]--;
        if (inDegree[next] <= 0 && !visited.has(next)) queue.push(next);
      }
    }
  } else if (requestedMode === 'pipeline') {
    for (let i = 1; i < rawSteps.length; i++) {
      depIndicesPerStep[i] = [i - 1];
    }
  }

  // Compute longest-path stageIndex per step
  const stageIndices = rawSteps.map(() => 0);
  const resolved = new Set();
  for (let pass = 0; pass < rawSteps.length; pass++) {
    for (let i = 0; i < rawSteps.length; i++) {
      if (resolved.has(i)) continue;
      const deps = depIndicesPerStep[i];
      if (deps.every(d => resolved.has(d))) {
        stageIndices[i] = deps.length ? Math.max(...deps.map(d => stageIndices[d])) + 1 : 0;
        resolved.add(i);
      }
    }
  }

  const stageCount = stageIndices.length ? Math.max(...stageIndices) + 1 : 0;
  let effectiveMode = requestedMode || (hasExplicitDeps ? 'dag' : 'parallel');
  if (effectiveMode !== 'loop' && hasExplicitDeps && stageCount > 1) {
    const stageSizes = new Array(stageCount).fill(0);
    for (const s of stageIndices) stageSizes[s]++;
    effectiveMode = stageSizes.some(c => c > 1) ? 'dag' : 'pipeline';
  }

  const steps = rawSteps.map((step, i) => ({
    ...step,
    stepId: stepIds[i],
    stepIndex: i,
    stepNumber: i + 1,
    stageIndex: stageIndices[i],
    dependsOnStepIds: depIndicesPerStep[i].map(d => stepIds[d]),
    dependsOnStepNumbers: depIndicesPerStep[i].map(d => d + 1),
    capability: step.capability === 'readOnly' ? 'readOnly' : 'write',
    ...(effectiveMode === 'loop' ? { loopRole: i === rawSteps.length - 1 ? 'critic' : 'worker' } : {}),
  }));

  return { mode: effectiveMode, steps, stageCount };
}

module.exports = {
  DEFAULT_LOOP_MAX_ROUNDS,
  MAX_LOOP_MAX_ROUNDS,
  clampLoopMaxRounds,
  evaluateLoopCriticVerdict,
  detectExplicitDelegationMode,
  normalizeDelegationPlan,
};
