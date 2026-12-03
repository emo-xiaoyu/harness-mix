const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const antigravity = require('../src/main/adapters/antigravity');

(async () => {
  const { manifest, create, parseModelsOutput, parseUsage, formatPrompt, prepareImageAttachments, formatAntigravityResultError, modelSupportsEffort, ANTIGRAVITY_PERMISSION_MODES } = antigravity;

  // 1. Manifest
  assert.equal(manifest.id, 'antigravity');
  assert.equal(manifest.name, 'Antigravity');
  assert.equal(manifest.icon, 'antigravity-color.svg');
  assert.equal(manifest.capabilities.streaming, true);
  assert.equal(manifest.capabilities.thinking, true);
  assert.equal(manifest.capabilities.tools, true);
  assert.equal(manifest.capabilities.approvals, true);
  assert.equal(manifest.capabilities.questions, true);
  assert.equal(manifest.capabilities.models, true);
  assert.equal(manifest.capabilities.thinkingLevels, true);
  assert.equal(manifest.capabilities.permissionModes, true);
  assert.equal(manifest.capabilities.resume, true);
  assert.equal(manifest.capabilities.fork, true);
  assert.equal(manifest.capabilities.forkFromMessage, true);
  assert.equal(manifest.capabilities.attachments, true);

  // 2. parseModelsOutput
  const sampleModelsOutput = `
Fetching available models...
gemini-3.8-flash-high\tGemini 3.8 Flash (High)
gemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)
gemini-3.8-flash-low\tGemini 3.8 Flash (Low)
gemini-3.1-pro-high\tGemini 3.1 Pro (High)
gemini-3.1-pro-low\tGemini 3.1 Pro (Low)
claude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)
gpt-oss-120b-medium\tGPT-OSS 120B (Medium)
`;
  const models = parseModelsOutput(sampleModelsOutput);
  assert.ok(models.length >= 4);

  const flash = models.find(m => m.id === 'gemini-3.8-flash');
  assert.ok(flash);
  assert.equal(flash.name, 'Gemini 3.8 Flash');
  assert.equal(flash.provider, 'google');
  assert.equal(flash.efforts.length, 3);
  assert.equal(flash.efforts[0].id, 'low');
  assert.equal(flash.efforts[2].id, 'high');
  assert.equal(flash.defaultEffort, 'high');
  assert.equal(flash.contextWindow, 1_048_576);
  assert.equal(modelSupportsEffort(flash), true);

  const claude = models.find(m => m.id === 'claude-sonnet-4-6');
  assert.ok(claude);
  assert.equal(claude.provider, 'anthropic');
  assert.equal(claude.contextWindow, 200_000);
  assert.equal(modelSupportsEffort(claude), false);
  assert.equal(modelSupportsEffort({ id: 'claude-sonnet-4-6' }), false);

  // 3. parseUsage
  const usage = parseUsage({
    input_tokens: 1200,
    output_tokens: 300,
    thinking_tokens: 150,
    total_tokens: 1650,
    context_used_tokens: 25000,
  }, 'gemini-3.8-flash');
  assert.equal(usage.inputTokens, 1200);
  assert.equal(usage.outputTokens, 300);
  assert.equal(usage.reasoningOutputTokens, 150);
  assert.equal(usage.contextWindow, 1_048_576);
  assert.equal(usage.tokens, 25000);
  assert.ok(usage.contextPercent > 2.3 && usage.contextPercent < 2.5);

  // 4. formatPrompt
  const rawPrompt = '帮我修改 app.js';
  const formatted = formatPrompt(rawPrompt);
  assert.ok(formatted.includes('write_to_file'));
  assert.ok(formatted.includes('replace_file_content'));
  assert.ok(formatted.includes(rawPrompt));

  // Slash commands / already instruction formatted should not duplicate
  assert.equal(formatPrompt('/usage'), '/usage');
  assert.equal(formatPrompt(formatted), formatted);

  // 5. Adapter lifecycle and Session
  const adapter = create(() => {});
  assert.equal(typeof adapter.open, 'function');
  assert.equal(typeof adapter.send, 'function');
  assert.equal(typeof adapter.cancel, 'function');
  assert.equal(typeof adapter.close, 'function');
  assert.equal(typeof adapter.respond, 'function');
  assert.equal(typeof adapter.fork, 'function');
  assert.equal(typeof adapter.listModelsFor, 'function');
  assert.equal(typeof adapter.setModel, 'function');
  assert.equal(typeof adapter.setThinkingLevel, 'function');
  assert.equal(typeof adapter.setPermissionMode, 'function');

  // 6. Inspect
  const inspection = await adapter.inspect();
  assert.ok(typeof inspection.available === 'boolean');
  assert.ok(typeof inspection.detail === 'string');

  // 7. Open session
  const openEvents = [];
  const session = await adapter.open({
    thread: {
      id: 'thread-1',
      nativeSessionId: 'conv-12345',
      cwd: 'E:\\harness-mix',
      restore: true,
      options: {
        model: { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
        thinking: 'medium',
        permissionMode: 'desktop',
      },
    },
    emit: (event) => openEvents.push(event),
    diagnostic: () => {},
  });
  assert.equal(session.nativeSessionId, 'conv-12345');
  assert.equal(session.thinkingLevel, 'medium');
  assert.equal(session.permissionMode, 'desktop');
  assert.ok(openEvents.some(e => e.kind === 'session' && e.nativeSessionId === 'conv-12345'));

  // 8. setModel, setThinkingLevel, setPermissionMode
  await adapter.setModel(session, { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' });
  assert.equal(session.model.id, 'gemini-3.1-pro');
  await adapter.setThinkingLevel(session, 'high');
  assert.equal(session.thinkingLevel, 'high');
  await adapter.setPermissionMode(session, 'skip');
  assert.equal(session.permissionMode, 'skip');

  // 9. Describe
  const desc = await adapter.describe();
  assert.ok(Array.isArray(desc.models));
  assert.equal(desc.thinkingLevels.length, 4);
  assert.equal(desc.permissionModes.length, 3);

  // 10. Fork session
  const forkEvents = [];
  const forked = await adapter.fork({
    id: 'thread-1',
    nativeSessionId: 'conv-12345',
    cwd: 'E:\\harness-mix',
    model: { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
    options: { thinking: 'high', permissionMode: 'default' },
  }, {
    emit: (e) => forkEvents.push(e),
    diagnostic: () => {},
  });
  assert.ok(forked.nativeSessionId);
  assert.notEqual(forked.nativeSessionId, 'conv-12345');
  assert.equal(forked.session.nativeSessionId, forked.nativeSessionId);
  assert.ok(forkEvents.some(e => e.kind === 'session' && e.nativeSessionId === forked.nativeSessionId));

  // 11. Image attachments
  const tmpRoot = path.join(os.tmpdir(), `agy-attach-test-${Date.now()}`);
  await fs.promises.mkdir(tmpRoot, { recursive: true });
  const localImg = path.join(tmpRoot, 'test.png');
  await fs.promises.writeFile(localImg, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'));
  const prepared = await prepareImageAttachments([
    { name: 'test.png', path: localImg },
    { name: 'inline.png', mime: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' },
  ], tmpRoot);
  assert.equal(prepared.imageEntries.length, 2);
  assert.equal(prepared.imageEntries[0].name, 'test.png');
  assert.notEqual(prepared.imageEntries[0].path, localImg.replace(/\\/g, '/'));
  assert.match(prepared.imageEntries[0].path, /[\\/]\.gemini[\\/]attachments[\\/]/);
  assert.equal(fs.readFileSync(prepared.imageEntries[0].path).toString('base64'), 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=');
  assert.ok(fs.existsSync(prepared.imageEntries[1].path));
  await fs.promises.unlink(localImg);
  assert.ok(fs.existsSync(prepared.imageEntries[0].path));
  const legacyPath = path.join(os.tmpdir(), `codex-clipboard-legacy-${Date.now()}.png`);
  await fs.promises.rm(legacyPath, { force: true }).catch(() => {});
  const legacySession = await adapter.open({
    thread: {
      id: 'legacy-image-thread',
      nativeSessionId: 'legacy-image-session',
      cwd: tmpRoot,
      messages: [{ role: 'user', attachments: [{ kind: 'image', path: legacyPath, data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' }] }],
      options: {},
    },
    emit: () => {},
    diagnostic: () => {},
  });
  assert.equal(fs.readFileSync(legacyPath).toString('base64'), 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=');
  await adapter.close(legacySession);
  await fs.promises.unlink(legacyPath).catch(() => {});
  await fs.promises.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});

  // 12. mergePendingStep
  const { mergePendingStep, cloneDatabase } = antigravity;
  const activeStep = {
    step_index: 2,
    state: 'ACTIVE',
    step_type: 'tool',
    tool_name: 'write_to_file',
    tool_info: {
      name: 'write_to_file',
      parameters: { TargetFile: 'test.txt', Description: 'create file' },
    },
  };
  const doneStep = {
    step_index: 2,
    state: 'DONE',
    step_type: 'tool',
    tool_info: {
      output: 'File written successfully',
    },
  };
  const merged = mergePendingStep(activeStep, doneStep);
  assert.equal(merged.state, 'DONE');
  assert.equal(merged.tool_name, 'write_to_file');
  assert.equal(merged.tool_info.name, 'write_to_file');
  assert.equal(merged.tool_info.parameters.TargetFile, 'test.txt');
  assert.equal(merged.tool_info.output, 'File written successfully');

  // 13. cloneDatabase with message turn pruning and summaries.db
  const mockHome = path.join(os.tmpdir(), `agy-mock-home-${Date.now()}`);
  const convDir = path.join(mockHome, '.gemini', 'antigravity-cli', 'conversations');
  await fs.promises.mkdir(convDir, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const sourceDbPath = path.join(convDir, 'source-conv.db');
  const db = new DatabaseSync(sourceDbPath);
  db.exec(`
    CREATE TABLE trajectory_meta (cascade_id TEXT);
    INSERT INTO trajectory_meta VALUES ('source-conv');
    CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER);
    INSERT INTO steps VALUES (1, 14), (2, 1), (3, 14), (4, 1);
    CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY);
    INSERT INTO gen_metadata VALUES (0), (1);
    CREATE TABLE executor_metadata (idx INTEGER PRIMARY KEY);
    INSERT INTO executor_metadata VALUES (0), (1);
    CREATE TABLE parent_references (idx INTEGER PRIMARY KEY);
    INSERT INTO parent_references VALUES (0), (1);
    CREATE TABLE battle_mode_infos (idx INTEGER PRIMARY KEY);
    INSERT INTO battle_mode_infos VALUES (0), (1);
  `);
  db.close();

  const sumDbPath = path.join(mockHome, '.gemini', 'antigravity-cli', 'conversation_summaries.db');
  const sumDb = new DatabaseSync(sumDbPath);
  sumDb.exec(`
    CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT, step_count INTEGER, last_modified_time TEXT);
    INSERT INTO conversation_summaries VALUES ('source-conv', 'Test Session', 4, '2026-09-01T00:00:00.000Z');
  `);
  sumDb.close();

  const clonedOk = await cloneDatabase('source-conv', 'derived-conv', 1, mockHome);
  assert.equal(clonedOk, true);

  const derivedDb = new DatabaseSync(path.join(convDir, 'derived-conv.db'));
  const meta = derivedDb.prepare('SELECT cascade_id FROM trajectory_meta').get();
  assert.equal(meta.cascade_id, 'derived-conv');
  const remainingSteps = derivedDb.prepare('SELECT count(*) as c FROM steps').get();
  assert.equal(remainingSteps.c, 2); // only first turn retained
  derivedDb.close();

  const sumDbCheck = new DatabaseSync(sumDbPath);
  const sumRow = sumDbCheck.prepare('SELECT * FROM conversation_summaries WHERE conversation_id = ?').get('derived-conv');
  assert.ok(sumRow);
  assert.equal(sumRow.title, 'Test Session');
  assert.equal(sumRow.step_count, 2);
  sumDbCheck.close();

  await fs.promises.rm(mockHome, { recursive: true, force: true }).catch(() => {});

  // 14. Quota and Credits parsing
  const mockUsageCommand = {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', name: 'Weekly Limit', window: 'weekly', remaining_fraction: 0.45, reset_time: '2026-09-16T01:12:46Z' },
            { id: 'gemini-5h', name: '5-Hour Limit', window: '5h', remaining_fraction: 0.80, reset_time: '2026-09-12T14:45:59Z' },
          ],
        },
      ],
    },
  };
  const { parseAntigravityUsageCommand } = antigravity;
  const quotaSnapshot = parseAntigravityUsageCommand(mockUsageCommand);
  assert.ok(quotaSnapshot);
  assert.equal(quotaSnapshot.periodType, 'weekly');
  assert.equal(quotaSnapshot.usedPercent, 55); // (1 - 0.45) * 100
  assert.equal(quotaSnapshot.resetsAt, '2026-09-16T01:12:46Z');
  assert.ok(Array.isArray(quotaSnapshot.productUsage));
  assert.equal(quotaSnapshot.productUsage[0].usagePercent, 20); // (1 - 0.8) * 100

  // 15. Native result failures must be visible instead of becoming an empty
  // successful turn. This is the real error returned by agy 1.2.2 for an
  // unsupported API location.
  const locationError = formatAntigravityResultError({
    status: 'ERROR',
    error: { code: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' },
  });
  assert.equal(locationError, 'Antigravity 回合失败：FAILED_PRECONDITION: User location is not supported for the API use.');

  const errorChild = new EventEmitter();
  errorChild.stdin = new PassThrough();
  errorChild.stdout = new PassThrough();
  errorChild.stderr = new PassThrough();
  let errorCommandArgs = [];
  let errorClosed = false;
  const closeErrorChild = () => {
    if (errorClosed) return;
    errorClosed = true;
    errorChild.stdout.end();
    errorChild.stderr.end();
    errorChild.emit('close', 0);
  };
  errorChild.stdin.once('data', () => setTimeout(() => {
    if (!errorClosed) errorChild.stdout.write(`${JSON.stringify({
      event: 'result',
      result: {
        conversation_id: 'fake-location-error',
        status: 'ERROR',
        error: { code: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' },
      },
    })}\n`);
  }, 1));
  errorChild.stdin.once('finish', () => setTimeout(closeErrorChild, 0));
  errorChild.kill = closeErrorChild;
  const errorAdapter = create(() => {}, { spawnProcess: (_bin, args) => { errorCommandArgs = args; return errorChild; }, resultDrainMs: 10, resultDrainMaxMs: 30 });
  const errorSession = await errorAdapter.open({
    thread: { id: 'fake-error-thread', cwd: os.tmpdir(), options: { model: { id: 'claude-sonnet-4-6' }, thinking: 'high', permissionMode: 'skip' } },
    emit: () => {},
    diagnostic: () => {},
  });
  const errorEvents = [];
  await assert.rejects(
    errorAdapter.send(errorSession, 'return an error', { emit: event => errorEvents.push(event) }),
    /User location is not supported for the API use/,
  );
  const errorEvent = errorEvents.find(event => event.kind === 'error');
  assert.equal(errorEvent?.message, locationError);
  assert.equal(errorCommandArgs.includes('--effort'), false);
  assert.equal(errorEvents.some(event => event.kind === 'completed'), false);
  assert.equal(errorSession.activeTurn, null);
  await errorAdapter.close(errorSession);

  // 16. A clean process exit without any result is also a protocol failure.
  const noResultChild = new EventEmitter();
  noResultChild.stdin = new PassThrough();
  noResultChild.stdout = new PassThrough();
  noResultChild.stderr = new PassThrough();
  let noResultClosed = false;
  const closeNoResultChild = () => {
    if (noResultClosed) return;
    noResultClosed = true;
    noResultChild.stdout.end();
    noResultChild.stderr.end();
    noResultChild.emit('close', 0);
  };
  noResultChild.stdin.once('data', () => setTimeout(closeNoResultChild, 1));
  noResultChild.kill = closeNoResultChild;
  const noResultAdapter = create(() => {}, { spawnProcess: () => noResultChild });
  const noResultSession = await noResultAdapter.open({
    thread: { id: 'fake-no-result-thread', cwd: os.tmpdir(), options: { permissionMode: 'skip' } },
    emit: () => {},
    diagnostic: () => {},
  });
  const noResultEvents = [];
  await assert.rejects(
    noResultAdapter.send(noResultSession, 'return nothing', { emit: event => noResultEvents.push(event) }),
    /未返回 result/,
  );
  assert.match(noResultEvents.find(event => event.kind === 'error')?.message || '', /未返回 result/);
  assert.equal(noResultEvents.some(event => event.kind === 'completed'), false);
  assert.equal(noResultSession.activeTurn, null);
  await noResultAdapter.close(noResultSession);

  // 17. A SUCCESS result with no assistant text triggers exactly one automatic
  // nudge retry in the same native conversation; only a repeated empty result
  // surfaces as an error.
  const makeEmptySuccessChild = (onPrompt) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    let closed = false;
    const closeChild = () => {
      if (closed) return;
      closed = true;
      child.stdout.end();
      child.stderr.end();
      child.emit('close', 0);
    };
    child.isClosed = () => closed;
    child.stdin.once('data', (chunk) => {
      const content = JSON.parse(String(chunk).trim()).message?.content || '';
      setTimeout(() => onPrompt(child, content, closeChild), 1);
    });
    child.stdin.once('finish', () => setTimeout(closeChild, 0));
    child.kill = closeChild;
    return child;
  };
  const writeStream = (child, event) => {
    if (!child.isClosed()) child.stdout.write(`${JSON.stringify(event)}\n`);
  };

  // 17a. First attempt empty, nudge retry answers → turn completes, no error.
  const retryChildren = [];
  const retryArgs = [];
  const retryAdapter = create(() => {}, {
    spawnProcess: (_bin, args) => {
      retryArgs.push(args);
      const attempt = retryChildren.length;
      const child = makeEmptySuccessChild((c, content) => {
        if (attempt === 0) {
          writeStream(c, { event: 'init', conversation_id: 'fake-empty-success' });
          writeStream(c, { event: 'result', result: { conversation_id: 'fake-empty-success', status: 'SUCCESS', response: '' } });
        } else {
          c.nudgePrompt = content;
          writeStream(c, { event: 'init', conversation_id: 'fake-empty-success' });
          writeStream(c, {
            event: 'step_update',
            step_update: { conversation_id: 'fake-empty-success', step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: 'late recovered answer' },
          });
          writeStream(c, { event: 'result', result: { conversation_id: 'fake-empty-success', status: 'SUCCESS', num_turns: 2, response: 'late recovered answer' } });
        }
      });
      retryChildren.push(child);
      return child;
    },
    resultDrainMs: 10,
    resultDrainMaxMs: 20,
  });
  const retrySession = await retryAdapter.open({
    thread: { id: 'fake-empty-retry-thread', cwd: os.tmpdir(), options: { permissionMode: 'skip' } },
    emit: () => {},
    diagnostic: () => {},
  });
  const retryEvents = [];
  await retryAdapter.send(retrySession, 'return an empty success', { emit: event => retryEvents.push(event) });
  assert.equal(retryChildren.length, 2);
  assert.match(retryChildren[1].nudgePrompt || '', /previous turn ended WITHOUT any visible assistant response/);
  const resumeIdx = retryArgs[1].indexOf('--conversation');
  assert.ok(resumeIdx >= 0);
  assert.equal(retryArgs[1][resumeIdx + 1], 'fake-empty-success');
  assert.equal(retryEvents.filter(event => event.kind === 'error').length, 0);
  assert.ok(retryEvents.some(event => event.kind === 'status' && /自动补问/.test(event.text || '')));
  assert.equal(retryEvents.filter(event => event.kind === 'text-delta').map(event => event.text).join(''), 'late recovered answer');
  assert.ok(retryEvents.some(event => event.kind === 'completed'));
  assert.equal(retrySession.activeTurn, null);
  await retryAdapter.close(retrySession);

  // 17b. Every attempt empty → rejects, error emitted exactly once (final attempt).
  let alwaysEmptySpawns = 0;
  const alwaysEmptyAdapter = create(() => {}, {
    spawnProcess: () => {
      alwaysEmptySpawns += 1;
      return makeEmptySuccessChild((c) => {
        writeStream(c, { event: 'init', conversation_id: 'fake-empty-success' });
        writeStream(c, { event: 'result', result: { conversation_id: 'fake-empty-success', status: 'SUCCESS', response: '' } });
      });
    },
    resultDrainMaxMs: 20,
  });
  const alwaysEmptySession = await alwaysEmptyAdapter.open({
    thread: { id: 'fake-always-empty-thread', cwd: os.tmpdir(), options: { permissionMode: 'skip' } },
    emit: () => {},
    diagnostic: () => {},
  });
  const alwaysEmptyEvents = [];
  await assert.rejects(
    alwaysEmptyAdapter.send(alwaysEmptySession, 'return an empty success', { emit: event => alwaysEmptyEvents.push(event) }),
    /没有 assistant 文本/,
  );
  assert.equal(alwaysEmptySpawns, 2);
  assert.equal(alwaysEmptyEvents.filter(event => event.kind === 'error').length, 1);
  assert.match(alwaysEmptyEvents.find(event => event.kind === 'error')?.message || '', /没有 assistant 文本/);
  assert.equal(alwaysEmptyEvents.some(event => event.kind === 'completed'), false);
  assert.equal(alwaysEmptySession.activeTurn, null);
  await alwaysEmptyAdapter.close(alwaysEmptySession);

  // 17c. Automatic retry disabled via env → single attempt, immediate error.
  process.env.HARNESSMIX_ANTIGRAVITY_EMPTY_RESULT_RETRIES = '0';
  try {
    let noRetrySpawns = 0;
    const noRetryAdapter = create(() => {}, {
      spawnProcess: () => {
        noRetrySpawns += 1;
        return makeEmptySuccessChild((c) => {
          writeStream(c, { event: 'init', conversation_id: 'fake-empty-success' });
          writeStream(c, { event: 'result', result: { conversation_id: 'fake-empty-success', status: 'SUCCESS', response: '' } });
        });
      },
      resultDrainMaxMs: 20,
    });
    const noRetrySession = await noRetryAdapter.open({
      thread: { id: 'fake-no-retry-thread', cwd: os.tmpdir(), options: { permissionMode: 'skip' } },
      emit: () => {},
      diagnostic: () => {},
    });
    const noRetryEvents = [];
    await assert.rejects(
      noRetryAdapter.send(noRetrySession, 'return an empty success', { emit: event => noRetryEvents.push(event) }),
      /没有 assistant 文本/,
    );
    assert.equal(noRetrySpawns, 1);
    assert.equal(noRetryEvents.filter(event => event.kind === 'error').length, 1);
    await noRetryAdapter.close(noRetrySession);
  } finally {
    delete process.env.HARNESSMIX_ANTIGRAVITY_EMPTY_RESULT_RETRIES;
  }

  // 18. An empty view_file result must not close the Core turn before a late
  // assistant response. This is the stream shape produced for image files by
  // agy: the terminal tool step has no tool_info.output field.
  const fakeChild = new EventEmitter();
  fakeChild.stdin = new PassThrough();
  fakeChild.stdout = new PassThrough();
  fakeChild.stderr = new PassThrough();
  let fakePrompt = '';
  let fakeClosed = false;
  const closeFakeChild = () => {
    if (fakeClosed) return;
    fakeClosed = true;
    fakeChild.stdout.end();
    fakeChild.stderr.end();
    fakeChild.emit('close', 0);
  };
  fakeChild.stdin.once('data', (chunk) => {
    fakePrompt = JSON.parse(String(chunk).trim()).message?.content || '';
    const emit = (event, delay = 0) => setTimeout(() => {
      if (!fakeClosed) fakeChild.stdout.write(`${JSON.stringify(event)}\n`);
    }, delay);
    emit({ event: 'init', conversation_id: 'fake-empty-view-file' });
    emit({
      event: 'step_update',
      step_update: {
        conversation_id: 'fake-empty-view-file',
        step_index: 0,
        state: 'DONE',
        step_type: 'agent_response',
        text_delta: 'checking image... ',
      },
    }, 1);
    emit({
      event: 'step_update',
      step_update: {
        conversation_id: 'fake-empty-view-file',
        step_index: 1,
        state: 'ACTIVE',
        step_type: 'tool',
        tool_name: 'view_file',
        tool_info: { name: 'view_file', parameters: { AbsolutePath: 'image.png' } },
      },
    }, 5);
    emit({
      event: 'step_update',
      step_update: {
        conversation_id: 'fake-empty-view-file',
        step_index: 1,
        state: 'DONE',
        step_type: 'tool',
        tool_name: 'view_file',
        tool_info: { name: 'view_file', parameters: { AbsolutePath: 'image.png' } },
      },
    }, 10);
    emit({
      event: 'result',
      result: {
        conversation_id: 'fake-empty-view-file',
        status: 'SUCCESS',
        num_turns: 1,
        response: '',
      },
    }, 15);
    emit({
      event: 'step_update',
      step_update: {
        conversation_id: 'fake-empty-view-file',
        step_index: 2,
        state: 'DONE',
        step_type: 'agent_response',
        text_delta: 'late answer',
      },
    }, 70);
  });
  fakeChild.stdin.once('finish', () => setTimeout(closeFakeChild, 0));
  fakeChild.kill = closeFakeChild;
  const fakeAdapter = create(() => {}, {
    spawnProcess: () => fakeChild,
    resultDrainMs: 20,
    resultDrainMaxMs: 250,
  });
  const fakeCwd = path.join(os.tmpdir(), `agy-empty-view-file-${Date.now()}`);
  const fakeImagePath = path.join(fakeCwd, 'codex-clipboard-stale.png');
  const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  await fs.promises.mkdir(fakeCwd, { recursive: true });
  await fs.promises.writeFile(fakeImagePath, Buffer.from(tinyPng, 'base64'));
  const fakeSession = await fakeAdapter.open({
    thread: { id: 'fake-thread', cwd: fakeCwd, options: { permissionMode: 'skip' } },
    emit: () => {},
    diagnostic: () => {},
  });
  const fakeEvents = [];
  await fakeAdapter.send(fakeSession, 'inspect image', { emit: event => fakeEvents.push(event) }, {
    images: [{ name: 'codex-clipboard-stale.png', path: fakeImagePath, data: tinyPng }],
  });
  assert.match(fakePrompt, /[\\/]\.gemini[\\/]attachments[\\/]/);
  assert.ok(!fakePrompt.includes(fakeImagePath.replace(/\\/g, '/')));
  await fs.promises.unlink(fakeImagePath);
  const fakeTool = fakeEvents.filter(event => event.kind === 'tool').at(-1);
  assert.equal(fakeTool?.title, 'view_file');
  assert.equal(fakeTool?.state, 'done');
  assert.equal(fakeTool?.output, undefined);
  assert.equal(fakeEvents.filter(event => event.kind === 'text-delta').map(event => event.text).join(''), 'checking image... late answer');
  assert.ok(fakeEvents.findIndex(event => event.kind === 'text-delta') < fakeEvents.findIndex(event => event.kind === 'completed'));
  await fakeAdapter.close(fakeSession);
  await fs.promises.rm(fakeCwd, { recursive: true, force: true }).catch(() => {});

  // 19. Close session
  await adapter.close(session);

  // 20. WinINET system proxy → env passthrough. Console children cannot see
  // the Windows system proxy; agy only honors HTTP(S)_PROXY env vars, so
  // without this passthrough its OAuth refresh black-holes and every spawn
  // re-triggers interactive login.
  const { systemProxyEnv, parseWininetProxyTarget, parseWininetProxyOverride, withProxyScheme } = require('../src/main/native/process-utils');
  assert.deepEqual(parseWininetProxyTarget('127.0.0.1:7897'), { http: '127.0.0.1:7897', https: '127.0.0.1:7897' });
  assert.deepEqual(parseWininetProxyTarget('http=1.2.3.4:8080;https=5.6.7.8:8443;ftp=9.9.9.9:21'), { http: '1.2.3.4:8080', https: '5.6.7.8:8443' });
  assert.deepEqual(parseWininetProxyTarget('socks=127.0.0.1:7890'), { http: 'socks5://127.0.0.1:7890', https: 'socks5://127.0.0.1:7890' });
  assert.equal(parseWininetProxyTarget(''), null);
  assert.equal(withProxyScheme('127.0.0.1:7897'), 'http://127.0.0.1:7897');
  assert.equal(withProxyScheme('socks5://127.0.0.1:7890'), 'socks5://127.0.0.1:7890');
  assert.equal(
    parseWininetProxyOverride('localhost;127.*;192.168.*;10.*;172.16.*;172.31.*;<local>'),
    'localhost,127.0.0.1,::1,192.168.0.0/16,10.0.0.0/8,172.16.0.0/12',
  );
  assert.equal(parseWininetProxyOverride('*.corp.example;internal.example'), 'localhost,127.0.0.1,::1,.corp.example,internal.example');
  assert.equal(parseWininetProxyOverride(''), null);
  const proxyEnv = await systemProxyEnv();
  assert.equal(typeof proxyEnv, 'object');
  for (const value of Object.values(proxyEnv)) assert.equal(typeof value, 'string');
  // Host env never gains injected keys it already defines (per-variable precedence).
  for (const key of Object.keys(proxyEnv)) {
    assert.equal(process.env[key], undefined, `injected ${key} must not override host env`);
  }

  // 21. PAC (AutoConfigURL) directive extraction + per-variable env gap fill.
  // A PAC-only proxy setup and an incomplete explicit env previously both fell
  // back to direct connections, re-triggering agy login on every spawn.
  const { parsePacProxyDirectives, fillProxyEnvGaps } = require('../src/main/native/process-utils');
  assert.deepEqual(
    parsePacProxyDirectives('function FindProxyForURL(url, host) { return "PROXY 127.0.0.1:7897; DIRECT"; }'),
    { http: '127.0.0.1:7897', https: '127.0.0.1:7897' },
  );
  assert.deepEqual(parsePacProxyDirectives('return "SOCKS5 127.0.0.1:7890; DIRECT"'), { http: 'socks5://127.0.0.1:7890', https: 'socks5://127.0.0.1:7890' });
  assert.equal(parsePacProxyDirectives('return "DIRECT"'), null);
  assert.equal(parsePacProxyDirectives(''), null);
  assert.deepEqual(
    fillProxyEnvGaps({ HTTPS_PROXY: 'http://explicit:1' }, { HTTP_PROXY: 'a', http_proxy: 'a', HTTPS_PROXY: 'b', https_proxy: 'b', NO_PROXY: 'c', no_proxy: 'c' }),
    { HTTP_PROXY: 'a', http_proxy: 'a', NO_PROXY: 'c', no_proxy: 'c' },
  );
  assert.deepEqual(fillProxyEnvGaps({ http_proxy: 'x' }, { HTTP_PROXY: 'a', http_proxy: 'a' }), {});
  assert.deepEqual(fillProxyEnvGaps(null, { HTTP_PROXY: 'a' }), { HTTP_PROXY: 'a' });

  // 22. Quota failure cooldown: when agy has no usable keyring token every
  // spawn re-runs OAuth and opens a browser login page, and background paths
  // (startup probe, health refresh, accounts list) probe quota repeatedly.
  // After one failure the cooldown suppresses further spawns entirely.
  antigravity.resetAntigravityQuotaCooldown();
  let quotaRuns = 0;
  const quotaFail = (bin, args, opts, cb) => { quotaRuns += 1; cb(null, ''); };
  assert.equal(await antigravity.fetchAntigravityQuota('agy-fake', { execRunner: quotaFail, now: () => 1000 }), null);
  assert.equal(quotaRuns, 1);
  // 冷却期内：后台路径再查配额也不再拉起 agy（不再弹登录页）。
  assert.equal(await antigravity.fetchAntigravityQuota('agy-fake', { execRunner: quotaFail, now: () => 2000 }), null);
  assert.equal(quotaRuns, 1);
  const quotaUsageLine = JSON.stringify({ event: 'command_result', command: mockUsageCommand }) + '\n';
  // 冷却过期后可重试，成功清除冷却。
  assert.ok(await antigravity.fetchAntigravityQuota('agy-fake', { execRunner: (bin, args, opts, cb) => { quotaRuns += 1; cb(null, quotaUsageLine); }, now: () => 2000 + 5 * 60 * 1000 }));
  assert.equal(quotaRuns, 2);
  assert.equal(await antigravity.fetchAntigravityQuota('agy-fake', { execRunner: quotaFail, now: () => 2000 + 5 * 60 * 1000 + 1 }), null);
  assert.equal(quotaRuns, 3);
  antigravity.resetAntigravityQuotaCooldown();

  // 23. Custom models from settings.json, xhigh/max effort parsing, and modelProvider diagnostic
  const xhighModels = parseModelsOutput('gemini-4-pro-xhigh\tGemini 4 Pro (XHigh)\ngemini-4-pro-max\tGemini 4 Pro (Max)\n');
  assert.equal(xhighModels.length, 1);
  assert.deepEqual(xhighModels[0].efforts.map(e => e.id), ['xhigh', 'max']);
  assert.equal(xhighModels[0].defaultEffort, 'max');

  assert.deepEqual(
    antigravity.parseSettingsCustomModels({
      model: 'magpie/x',
      modelProvider: '',
      customModels: { 'magpie/auto/glm-5.2': { modelName: 'auto/glm-5.2' } },
    }),
    [],
  );

  const customModels = antigravity.parseSettingsCustomModels({
    model: 'magpie/codex/gpt-6.1-sol',
    modelProvider: 'gemini',
    customModels: {
      'magpie/codex/gpt-6.1-sol': { apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', modelName: 'codex/gpt-6.1-sol' },
      'magpie/auto/glm-5.3': { apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', modelName: 'auto/glm-5.3' },
    },
  });
  assert.equal(customModels.length, 2);
  assert.equal(customModels[0].id, 'magpie/codex/gpt-6.1-sol');
  assert.equal(customModels[0].name, 'codex/gpt-6.1-sol');
  assert.equal(customModels[0].provider, 'openai');
  assert.equal(customModels[1].provider, 'zai');

  let modelRuns = 0;
  const singleFlightAdapter = create(() => {}, {
    execRunner: (_bin, _args, _opts, cb) => {
      modelRuns += 1;
      setTimeout(() => cb(null, 'gemini-4-neon-high\tGemini 4 Neon (High)\n'), 25);
    },
  });
  const [d1, d2, d3] = await Promise.all([
    singleFlightAdapter.describe(),
    singleFlightAdapter.describe(),
    singleFlightAdapter.describe(),
  ]);
  assert.equal(modelRuns, 1);
  assert.equal(d1.models[0].id, 'gemini-4-neon');
  assert.equal(d2.models[0].id, 'gemini-4-neon');
  assert.equal(d3.models[0].id, 'gemini-4-neon');

  const mergedCatalog = antigravity.mergeModels([{ id: 'magpie/codex/gpt-6.1-sol', name: 'CLI Preferred' }], customModels);
  assert.equal(mergedCatalog.length, 2);
  assert.equal(mergedCatalog[0].name, 'CLI Preferred');

  assert.ok(antigravity.antigravitySettingsDiagnostic({ modelProvider: 'gemini' }, {}).includes('GEMINI_API_KEY'));
  assert.equal(antigravity.antigravitySettingsDiagnostic({ modelProvider: 'gemini' }, { GEMINI_API_KEY: 'set' }), '');
  assert.equal(antigravity.antigravitySettingsDiagnostic({ modelProvider: '' }, {}), '');

  console.log('antigravity adapter: manifest, models catalog, custom settings models, usage projection, quota/credits, prompt formatting, image attachments, session lifecycle, model switching, describe, fork, step merging, turn pruning, system proxy passthrough, PAC/env-gap fill, and quota failure cooldown passed');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
