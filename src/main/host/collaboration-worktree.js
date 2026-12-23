const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const run = promisify(execFile);

async function git(cwd, args, env = {}) {
  return (await run('git', ['--no-pager', '-c', 'core.quotepath=false', ...args], {
    cwd, windowsHide: true, timeout: 60000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
  })).stdout;
}

async function inspectWorkspace(cwd, workspace = null) {
  const result = {
    hostManaged: true,
    git: { available: false },
    worktree: { available: false, active: workspace?.mode === 'worktree' },
    finalDiff: { available: true, source: 'snapshot' },
  };
  try {
    const root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
    const head = (await git(cwd, ['rev-parse', '--verify', 'HEAD'])).trim();
    let branch = null;
    try { branch = (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim() || null; } catch {}
    const dirty = Boolean((await git(cwd, ['status', '--porcelain', '--untracked-files=normal'])).trim());
    result.git = { available: true, root, head, branch, dirty };
    result.worktree = {
      available: true,
      active: workspace?.mode === 'worktree',
      ...(workspace?.branch ? { branch: workspace.branch } : {}),
      ...(workspace?.root ? { root: workspace.root } : {}),
    };
  } catch (error) {
    result.git.reason = /not a git repository/i.test(error.stderr || '') ? 'not-a-git-repository' : 'git-unavailable';
  }
  return result;
}

// A private index snapshots tracked and non-ignored files without staging the user's index.
async function tree(cwd) {
  const index = path.join(os.tmpdir(), `harness-mix-index-${randomUUID()}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await git(cwd, ['read-tree', 'HEAD'], env);
    await git(cwd, ['add', '-A', '--', '.'], env);
    return (await git(cwd, ['write-tree'], env)).trim();
  } finally { await fs.rm(index, { force: true }); await fs.rm(`${index}.lock`, { force: true }); }
}

// Ignored build/dependency directories worth sharing with a fresh worktree, so
// isolated workers can actually run builds and tests instead of failing on a
// missing node_modules. Comma-separated override via HARNESS_MIX_WORKTREE_LINKS.
const DEFAULT_LINKED_DIRS = ['node_modules'];

// A directory junction on Windows needs no privileges; a dir symlink elsewhere.
// Failures are non-fatal: isolation must not break because a link could not be made.
async function linkWorkspaceDependencies(source, root) {
  const names = (process.env.HARNESS_MIX_WORKTREE_LINKS ? process.env.HARNESS_MIX_WORKTREE_LINKS : DEFAULT_LINKED_DIRS.join(','))
    .split(',').map(name => name.trim()).filter(Boolean);
  const linked = [];
  for (const name of names) {
    const target = path.join(source, name);
    if (!(await fs.stat(target).catch(() => null))?.isDirectory()) continue;
    const link = path.join(root, name);
    if (await fs.lstat(link).catch(() => null)) continue;
    try {
      await fs.symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
      linked.push(name);
    } catch {}
  }
  return linked;
}

async function createWorkspace(cwd, id, mode = 'auto') {
  if (mode === 'shared') return { mode: 'shared', cwd };
  let source;
  try { source = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim(); }
  catch (error) {
    if (mode === 'auto' && /not a git repository/i.test(error.stderr || '')) return { mode: 'shared', cwd };
    throw new Error(`无法建立隔离工作区：${error.stderr || error.message}`);
  }
  // Git for Windows may return the repository root using a different spelling
  // (for example a long path) than Node's original cwd (for example RUNNER~1).
  // Canonicalize both paths before computing the nested cwd, otherwise
  // path.relative() can escape the new worktree and point back at the source.
  source = await fs.realpath(source);
  const canonicalCwd = await fs.realpath(cwd);
  const baseCommit = (await git(source, ['rev-parse', '--verify', 'HEAD'])).trim();
  const baseTree = await tree(source);
  // Keep the snapshot reachable across git gc, independently of the mutable worker index.
  const seed = (await git(source, ['-c', 'user.name=Harness Mix', '-c', 'user.email=harness-mix@localhost', 'commit-tree', baseTree, '-p', baseCommit, '-m', `Harness Mix isolated snapshot ${id}`])).trim();
  await git(source, ['update-ref', `refs/harness-mix/collaboration/${id}`, seed]);
  const root = path.join(path.dirname(source), `${path.basename(source)}-harness-worktrees`, id);
  const branch = `codex/collab-${id}`;
  await fs.mkdir(path.dirname(root), { recursive: true });
  await git(source, ['worktree', 'add', '-b', branch, root, baseCommit]);
  // Keep failed checkouts for inspection; never delete a workspace containing user/agent work.
  await git(root, ['read-tree', '--reset', '-u', baseTree]);
  await git(root, ['reset', '--mixed', 'HEAD']);
  const relative = path.relative(source, canonicalCwd);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error(`无法建立隔离工作区：工作目录不在 Git 根目录内 (${cwd})`);
  }
  const worktreeCwd = relative ? path.join(root, relative) : root;
  const linked = await linkWorkspaceDependencies(source, root);
  return { mode: 'worktree', root, cwd: worktreeCwd, source, branch, baseCommit, baseTree, ...(linked.length ? { linked } : {}) };
}

// Three-way merge candidate when the straight worker patch no longer applies to
// the source directory: fork both sides from baseCommit and merge them without a
// worktree via `git merge-tree --write-tree` (needs Git 2.38+). On success the
// review patch becomes diff(source current, merged) — exactly the worker's
// surviving changes — so the digest gate still authorizes what gets applied.
async function autoMergeCandidate(workspace, workerTree, sourceTreeOverride = null) {
  const sourceTree = sourceTreeOverride ?? await tree(workspace.source);
  const commitOf = async (treeOid) => (await git(workspace.source, [
    '-c', 'user.name=Harness Mix', '-c', 'user.email=harness-mix@localhost',
    'commit-tree', treeOid, '-p', workspace.baseCommit, '-m', 'Harness Mix merge candidate',
  ])).trim();
  let mergedTree;
  try {
    const [sourceCommit, workerCommit] = [await commitOf(sourceTree), await commitOf(workerTree)];    // merge-tree exits 1 on conflicts, which promisified execFile turns into a throw
    const out = await git(workspace.source, ['merge-tree', '--write-tree', sourceCommit, workerCommit]);
    mergedTree = out.split(/\r?\n/)[0].trim();
    if (!/^[0-9a-f]{40,64}$/u.test(mergedTree)) return null;
  } catch { return null; }
  const patch = await git(workspace.source, ['diff', '--binary', '--no-ext-diff', '--no-textconv', sourceTree, mergedTree, '--']);
  if (!patch) return null;
  return { patch, digest: createHash('sha256').update(patch).digest('hex'), autoMerged: true };
}

// Last accepted review per workspace object — lets applyWorkspace show WHAT
// changed since the reviewer approved, instead of a bare digest mismatch.
// In-memory only (WeakMap): nothing persisted, nothing survives a Host restart.
const lastReviews = new WeakMap();

const DIFF_OF_DIFF_CAP = 4000;

// Text-level diff between the patch the reviewer approved and the patch now on
// disk. `git diff --no-index` exits 1 to signal differences — expected here.
async function diffOfPatches(previousPatch, currentPatch) {
  if (!previousPatch || previousPatch === currentPatch) return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'harness-mix-dod-'));
  try {
    const approved = path.join(dir, 'reviewed.patch');
    const fresh = path.join(dir, 'current.patch');
    await fs.writeFile(approved, previousPatch);
    await fs.writeFile(fresh, currentPatch);
    let out;
    try {
      out = await git(dir, ['diff', '--no-index', '--unified=1', '--no-ext-diff', '--no-textconv', '--', approved, fresh]);
    } catch (error) {
      if (error.code !== 1) throw error;
      out = String(error.stdout || '');
    }
    out = out.trim();
    if (!out) return null;
    return out.length > DIFF_OF_DIFF_CAP ? `${out.slice(0, DIFF_OF_DIFF_CAP)}\n…（差异过长已截断）` : out;
  } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

async function reviewWorkspace(workspace) {
  if (workspace?.mode !== 'worktree') throw new Error('此任务使用共享目录，请在任务文件变更中审查');
  const currentTree = await tree(workspace.root);
  const patch = await git(workspace.root, ['diff', '--binary', '--no-ext-diff', '--no-textconv', workspace.baseTree, currentTree, '--']);
  const digest = createHash('sha256').update(patch).digest('hex');
  const result = { patch, digest, branch: workspace.branch, cwd: workspace.cwd, hasConflict: false, conflictingFiles: [] };
  // baseStale: the lead's directory has drifted from the snapshot this worktree
  // was seeded from (workspace.baseTree). Informational — a drifted base can
  // still apply cleanly — but the reviewer should know the ground moved.
  const sourceTree = await tree(workspace.source);
  result.baseStale = sourceTree !== workspace.baseTree;
  lastReviews.set(workspace, { digest, patch });
  if (patch) {
    const file = path.join(os.tmpdir(), `harness-mix-check-${randomUUID()}`);
    try {
      await fs.writeFile(file, patch);
      await git(workspace.source, ['apply', '--check', '--binary', file]);
    } catch (checkErr) {
      result.hasConflict = true;
      const stderr = String(checkErr.stderr || checkErr.message || '');
      const files = [...stderr.matchAll(/error:\s*patch failed:\s*([^:\r\n]+)/g)].map(m => m[1].trim());
      result.conflictingFiles = files.length ? [...new Set(files)] : [];
      result.conflictReason = stderr.slice(0, 500);
      // Straight patch is stale; offer a three-way merge candidate as the reviewed
      // patch instead. Digest gates the merged result the reviewer actually sees.
      const candidate = await autoMergeCandidate(workspace, currentTree, sourceTree).catch(() => null);
      if (candidate) {
        Object.assign(result, candidate, { hadConflict: true, conflictingFiles: result.conflictingFiles });
        result.hasConflict = false;
        lastReviews.set(workspace, { digest: result.digest, patch: result.patch });
      }
    } finally {
      await fs.rm(file, { force: true }).catch(() => {});
    }
  }
  return result;
}

async function applyWorkspace(workspace, expectedDigest) {
  // Grab the previously approved patch before reviewWorkspace() below replaces
  // the stash with the fresh review — it is exactly what the digest was minted from.
  const approved = lastReviews.get(workspace);
  const approvedPatch = approved?.digest === expectedDigest ? approved.patch : null;
  const review = await reviewWorkspace(workspace);
  if (!expectedDigest || review.digest !== expectedDigest) {
    const inter = await diffOfPatches(approvedPatch, review.patch).catch(() => null);
    const detail = inter
      ? `\n\n与上次审查内容的差异（审查版本 → 当前版本）：\n${inter}`
      : '\n（无与该 digest 对应的审查记录可比对；请重新 review 获取最新改动与 digest）';
    throw new Error(`子任务改动已变化，请重新审查${detail}`);
  }
  if (!review.patch) return review;
  if (review.hasConflict) {
    const fileList = review.conflictingFiles.length
      ? review.conflictingFiles.map(f => `  - ${f}`).join('\n')
      : '  (主工作区当前状态与补丁不兼容，且自动三方合并不可用或仍有冲突)';
    throw new Error(
      `无法应用工作区改动：检测到文件合并冲突。\n冲突文件：\n${fileList}\n` +
      `建议操作：\n1. 可在子任务独立工作区 (${workspace.cwd}) 中手动合并或解决冲突；\n` +
      `2. 使用 pushWorkspace 将隔离分支 (${workspace.branch}) 推送至 Git 远程仓库以发起 PR；\n` +
      `3. 或使用 discardWorkspace 放弃并删除该分支。`
    );
  }
  const file = path.join(os.tmpdir(), `harness-mix-patch-${randomUUID()}`);
  try {
    await fs.writeFile(file, review.patch);
    await git(workspace.source, ['apply', '--binary', file]);
  } catch (error) {
    throw new Error(`应用改动失败：${error.stderr || error.message}`);
  } finally { await fs.rm(file, { force: true }).catch(() => {}); }
  return review;
}

// workspace.root is persisted state; before any recursive delete, assert it still
// lives inside the managed `<source>-harness-worktrees/` container so a corrupted
// or tampered record can never turn a cleanup into an arbitrary rm -rf.
function managedContainerOf(workspace) {
  if (!workspace?.source || !workspace?.root) return null;
  return path.join(path.dirname(workspace.source), `${path.basename(workspace.source)}-harness-worktrees`);
}

function assertManagedRoot(workspace) {
  if (!workspace || workspace.mode !== 'worktree') return;
  const root = String(workspace.root || '');
  const resolvedRoot = path.resolve(root);
  const container = managedContainerOf(workspace);
  if (container) {
    const resolvedContainer = path.resolve(container);
    const rel = path.relative(
      process.platform === 'win32' ? resolvedContainer.toLowerCase() : resolvedContainer,
      process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot,
    );
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return;
    throw new Error(`拒绝删除非受管工作区：${root} 不在 ${container} 内`);
  }
  // No source recorded: fall back to the naming contract (container suffix + uuid-ish id).
  const parent = path.basename(path.dirname(resolvedRoot));
  const id = path.basename(resolvedRoot);
  if (!parent.endsWith('-harness-worktrees') || !/^[0-9a-f-]{16,}$/i.test(id)) {
    throw new Error(`拒绝删除非受管工作区：${root} 不符合隔离工作区命名约定`);
  }
}

async function removeWorkspace(workspace) {
  if (!workspace || workspace.mode !== 'worktree') return;
  assertManagedRoot(workspace);
  const id = path.basename(path.resolve(String(workspace.root || '')));
  if (workspace.source) {
    try {
      await git(workspace.source, ['worktree', 'remove', '--force', workspace.root]);
    } catch {}
    try {
      if (workspace.branch) await git(workspace.source, ['branch', '-D', workspace.branch]);
    } catch {}
    try {
      if (id && /^[0-9a-f-]+$/i.test(id)) await git(workspace.source, ['update-ref', '-d', `refs/harness-mix/collaboration/${id}`]);
    } catch {}
  }
  await fs.rm(workspace.root, { recursive: true, force: true }).catch(() => {});
}

async function discardWorkspace(workspace) {
  if (!workspace || workspace.mode !== 'worktree') return { discarded: false };
  await removeWorkspace(workspace);
  return { discarded: true, branch: workspace.branch };
}

// Ref names arrive from protocol params; keep them single refspecs (no ':'),
// option-like tokens and range tricks out of `update-ref`/`push`.
const REF_NAME_PATTERN = /^(?!-)(?!.*\.\.)[A-Za-z0-9._\-]+(?:\/[A-Za-z0-9._\-]+)*$/;

function assertRefName(value, label) {
  if (typeof value !== 'string' || !REF_NAME_PATTERN.test(value) || value.length > 256) {
    throw new Error(`非法的 Git ${label}：'${value}'`);
  }
}

async function pushWorkspace(workspace, remote = 'origin', remoteBranch = workspace.branch) {
  if (!workspace || workspace.mode !== 'worktree') throw new Error('仅隔离工作区支持推送远程分支');
  assertRefName(workspace.branch, '分支名');
  assertRefName(remoteBranch, '目标分支名');
  const currentTree = await tree(workspace.root);
  let parentCommit = workspace.baseCommit;
  try {
    parentCommit = (await git(workspace.source, ['rev-parse', workspace.branch])).trim();
  } catch {}
  const commitMsg = `Harness Mix collaboration: ${workspace.branch}`;
  const newCommit = (await git(workspace.source, [
    '-c', 'user.name=Harness Mix',
    '-c', 'user.email=harness-mix@localhost',
    'commit-tree', currentTree,
    '-p', parentCommit,
    '-m', commitMsg,
  ])).trim();
  await git(workspace.source, ['update-ref', `refs/heads/${workspace.branch}`, newCommit]);
  const remotes = (await git(workspace.source, ['remote'])).split(/\r?\n/).map(r => r.trim()).filter(Boolean);
  if (!remotes.includes(remote)) {
    throw new Error(`Git 远程 '${remote}' 不存在。可用远程：${remotes.join(', ') || '无'}`);
  }
  await git(workspace.source, ['push', remote, `${workspace.branch}:${remoteBranch}`]);
  return { remote, branch: remoteBranch, commit: newCommit, pushed: true };
}

// Inventory of isolated worktrees beside the caller's repository. keepRoots is a
// set of lowercase absolute roots still referenced by live jobs; anything else
// under <repo>-harness-worktrees/ is a cleanup candidate (e.g. left behind after
// a Host crash). Pruning only touches unreferenced entries.
async function listWorktrees(cwd, keepRoots = new Set()) {
  let source;
  try { source = await fs.realpath((await git(cwd, ['rev-parse', '--show-toplevel'])).trim()); }
  catch { return { git: false, worktrees: [] }; }
  const dir = path.join(path.dirname(source), `${path.basename(source)}-harness-worktrees`);
  let ids = [];
  try { ids = await fs.readdir(dir); } catch { return { git: true, source, dir, worktrees: [] }; }
  const worktrees = [];
  for (const id of ids) {
    const root = path.join(dir, id);
    if (!(await fs.stat(root).catch(() => null))?.isDirectory()) continue;
    worktrees.push({ id, root, branch: `codex/collab-${id}`, referenced: keepRoots.has(root.toLowerCase()) });
  }
  return { git: true, source, dir, worktrees };
}

async function pruneWorktrees(cwd, keepRoots = new Set()) {
  const inventory = await listWorktrees(cwd, keepRoots);
  if (!inventory.git) throw new Error('当前目录不在 Git 仓库内，无法清理隔离工作区');
  const pruned = [];
  const kept = [];
  for (const entry of inventory.worktrees) {
    if (entry.referenced) { kept.push(entry.id); continue; }
    await removeWorkspace({ mode: 'worktree', root: entry.root, source: inventory.source, branch: entry.branch });
    try { await git(inventory.source, ['update-ref', '-d', `refs/harness-mix/collaboration/${entry.id}`]); } catch {}
    pruned.push(entry.id);
  }
  return { pruned, kept, dir: inventory.dir };
}

module.exports = { createWorkspace, inspectWorkspace, reviewWorkspace, applyWorkspace, removeWorkspace, discardWorkspace, pushWorkspace, listWorktrees, pruneWorktrees, git, tree };
