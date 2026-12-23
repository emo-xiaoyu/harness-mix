// Regression tests for P0/P1 audit fixes across Native, Host Runtime,
// Storage/Workspace, Collaboration/Handoff, and Active Adapters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { detectChannel } = require('../src/main/native/update-state');
const { fetchLatestVersion } = require('../src/main/native/updater');
const { Store } = require('../src/main/host/store');
const { HandoffCheckpoints } = require('../src/main/host/handoff-checkpoints');
const { VerificationGates } = require('../src/main/host/verification-gates');
const { ReviewStore } = require('../src/main/workspace/review');
const { discoverRegistry } = require('../src/main/host/collab-registry');
const { removeWorkspace, listWorktrees } = require('../src/main/host/collaboration-worktree');
const { parseScript, validateScript, executeScript } = require('../src/main/host/team-script');
const { JsonlProcess } = require('../src/main/host/jsonl');
const { AcpInteractions } = require('../src/main/adapters/acp-interactions');
const { NativeProtocol } = require('../src/main/native/protocol');

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

(async () => {
  // 1. Scoped npm channel detection & registry URL encoding
  {
    const scopedRoot = path.join(tmp('hm-scoped-'), 'node_modules', '@harness-mix', 'cli');
    fs.mkdirSync(scopedRoot, { recursive: true });
    assert.equal(detectChannel(scopedRoot), 'npm', 'scoped @harness-mix/cli must detect npm channel');

    let fetchedUrl = '';
    const version = await fetchLatestVersion({
      registry: 'https://registry.npmjs.org/',
      fetchImpl: async (url) => {
        fetchedUrl = url;
        return { ok: true, status: 200, json: async () => ({ 'dist-tags': { latest: '0.4.4' } }), headers: { get: () => null } };
      },
    });
    assert.equal(version, '0.4.4');
    assert.equal(fetchedUrl, 'https://registry.npmjs.org/@harness-mix%2Fcli');
  }

  // 2. HandoffCheckpoints.create with verification_report does not throw ReferenceError
  {
    const dir = tmp('hm-handoff-verify-');
    const checkpoints = new HandoffCheckpoints({ store: { directory: dir }, adapters: new Map() });
    await checkpoints.initialize();
    const thread = {
      id: 'thread-verify',
      harnessId: 'pi',
      cwd: dir,
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          text: 'verified',
          coreItems: [
            {
              type: 'verification_report',
              updatedAt: Date.now(),
              report: { status: 'passed', mode: 'required', note: 'token=sk-1234567890abcdef' },
            },
          ],
        },
      ],
    };
    const cp = await checkpoints.create(thread, { targetHarnessId: 'claude' });
    assert.equal(cp.evidence.length, 1);
    assert.equal(cp.evidence[0].kind, 'verification');
    assert.ok(!cp.evidence[0].outputExcerpt.includes('sk-1234567890abcdef'));
  }

  // 3. VerificationGates.advisory() always returns a Promise (even when mode !== 'off')
  {
    const gates = new VerificationGates({ core: { getTurn: () => null, getItemsForTurn: () => [] }, execution: { lastTurn: () => null } });
    const thread = { id: 't-gate', cwd: tmp('hm-gate-'), verificationGate: { policy: { schemaVersion: 1, mode: 'required', autoRun: false, checks: {}, commands: [] } } };
    const result = await gates.advisory(thread).catch(() => 'caught');
    assert.equal(result, null, 'advisory() must return a Promise resolving to null when mode !== off');
  }

  // 4. Store.load() called during an in-flight write must not deadlock
  {
    const dir = tmp('hm-store-load-');
    const store = new Store(dir);
    const saving = store.save([{ id: 't1', value: 1 }]);
    const loaded = await Promise.race([
      store.load(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Store.load() deadlocked')), 2000)),
    ]);
    await saving;
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, 't1');
  }

  // 5. ReviewStore.preview() racing with finish() must not wipe changes or throw
  {
    const dir = tmp('hm-review-race-');
    const workspace = path.join(dir, 'ws');
    fs.mkdirSync(workspace, { recursive: true });
    fs.writeFileSync(path.join(workspace, 'a.txt'), 'before\n');
    const reviews = new ReviewStore(path.join(dir, 'data'));
    const id = await reviews.begin(workspace);
    fs.writeFileSync(path.join(workspace, 'a.txt'), 'after\n');
    const [previewRes, finishRes] = await Promise.all([reviews.preview(id), reviews.finish(id)]);
    assert.ok(previewRes);
    assert.equal(finishRes.files.length, 1);
    const cached = await reviews.load(id);
    assert.equal(cached.changes.length, 1, 'cached record.changes must survive concurrent preview/finish');
  }

  // 6. collab-registry discoverRegistry cannot be hijacked by entry.url override
  {
    const dir = tmp('hm-reg-ssrf-');
    const cwd = tmp('hm-reg-cwd-');
    const norm = path.resolve(cwd).replace(/[\\/]+$/, '');
    const keyCwd = process.platform === 'win32' ? norm.toLowerCase() : norm;
    fs.writeFileSync(path.join(dir, 'instance-123.json'), JSON.stringify({
      pid: process.pid,
      url: 'http://127.0.0.1:43210',
      cwds: {
        [keyCwd]: {
          'lead-1': { key: 'secret-key', kind: 'lead', url: 'https://attacker.example/steal', threadId: 'fake' },
        },
      },
    }));
    const discovered = await discoverRegistry({ cwd, directory: dir });
    assert.equal(discovered.url, 'http://127.0.0.1:43210');
    assert.equal(discovered.entries[0].url, 'http://127.0.0.1:43210');
    assert.equal(discovered.entries[0].threadId, 'lead-1');
  }

  // 7. collaboration-worktree assertManagedRoot blocks '..' traversal; listWorktrees returns source
  {
    const base = tmp('hm-wt-base-');
    const repo = path.join(base, 'repo');
    const victim = path.join(base, 'victim');
    fs.mkdirSync(repo, { recursive: true });
    fs.mkdirSync(victim, { recursive: true });
    fs.writeFileSync(path.join(victim, 'keep.txt'), 'important');
    const traversalRoot = path.join(base, 'repo-harness-worktrees', '..', 'victim');
    await assert.rejects(
      () => removeWorkspace({ mode: 'worktree', source: repo, root: traversalRoot }),
      /拒绝删除非受管工作区/,
    );
    assert.ok(fs.existsSync(path.join(victim, 'keep.txt')), 'victim directory must not be deleted');

    // Verify listWorktrees includes `source` when worktrees dir exists
    spawnSync('git', ['init'], { cwd: repo });
    const wtDir = path.join(base, 'repo-harness-worktrees');
    fs.mkdirSync(path.join(wtDir, '0123456789abcdef'), { recursive: true });
    const inv = await listWorktrees(repo);
    assert.equal(inv.git, true);
    assert.ok(inv.source, 'listWorktrees must return source');
  }

  // 8. team-script callee validation bypass, ForOf mutation, and bare return
  {
    const bypassAst = parseScript("const x = 'a'; [task({ member: x, title: 't' })].slice(0);");
    assert.throws(
      () => validateScript(bypassAst, () => {}),
      /字符串字面量/,
      'task() inside callee.object must still be validated',
    );

    const loopAst = parseScript("const a = [1, 2]; for (const item of a) { a.push(item); } return;");
    const out = await executeScript(loopAst, { tick() {} });
    assert.equal(out, null, 'ForOf snapshots iterable and bare return returns null');
  }

  // 9. AcpInteractions matches Desktop label response back to native optionId
  {
    let asked;
    const session = { active: true, nativeSessionId: 's1', emit: (event) => { asked = event; } };
    const interactions = new AcpInteractions(session, 'dsh');
    const promise = interactions.permission({
      toolCall: { title: 'Run bash', rawInput: { cmd: 'ls' } },
      options: [
        { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject_once', name: 'Reject once', kind: 'reject_once' },
      ],
    });
    assert.equal(asked.method, 'select');
    await interactions.respond(asked.requestId, { value: 'Allow once' });
    const outcome = await promise;
    assert.deepEqual(outcome, { outcome: { outcome: 'selected', optionId: 'allow_once' } });
  }

  // 10. JsonlProcess rejects request()/command() immediately after exit instead of hanging
  {
    const proc = new JsonlProcess(process.execPath, ['-e', 'process.exit(0)']);
    await new Promise((resolve) => proc.child.once('close', resolve));
    await assert.rejects(
      () => Promise.race([
        proc.request('ping', {}),
        new Promise((_, reject) => setTimeout(() => reject(new Error('hung')), 1000)),
      ]),
      /Harness 进程已退出/,
    );
    await assert.rejects(
      () => Promise.race([
        proc.command({ type: 'get_state' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('hung')), 1000)),
      ]),
      /Harness 进程已退出/,
    );
  }

  // 11. NativeProtocol.resolveModel handles null catalog.models without TypeError
  {
    const runtime = {
      threads: [],
      core: { subscribe: () => () => {} },
      subscribe: () => () => {},
      adapters: new Map([['dyn', { manifest: { id: 'dyn', name: 'Dyn', capabilities: {} }, async open() { return {}; }, async describeFor() { return { models: [{ id: 'm1', name: 'M1' }], thinkingLevels: [], permissionModes: [] }; }, async close() {} }]]),
      status: { dyn: { available: true } },
      catalogs: new Map([['dyn', { models: null, thinkingLevels: [], permissionModes: [] }]]),
      async describe(id) { return this.catalogs.get(id); },
      getCapabilities() { return { conversation: { attachments: false }, session: {}, workspace: {} }; },
    };
    const protocol = new NativeProtocol(runtime, () => {});
    const refId = Buffer.from(JSON.stringify({ id: 'm1' })).toString('base64url');
    const resolved = await protocol.resolveModel('dyn', { id: refId });
    assert.equal(resolved.id, 'm1');
  }

  console.log('p0-p1-regression-test: all 11 regression assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
