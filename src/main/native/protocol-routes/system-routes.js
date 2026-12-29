'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  fetchLatestVersion,
  remoteState,
  makeGit,
  asyncRun,
  resolveRegistry,
} = require('../updater');
const {
  detectChannel,
  compareVersions,
  readState,
} = require('../update-state');
const { nativeEnvironment } = require('../config');

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');

function readPackageVersion(fallback = '0.1.2') {
  try {
    return JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8')).version || fallback;
  } catch {
    return fallback;
  }
}

function registerSystemRoutes(routes, proto) {
  routes.set('harnessmix/integrations/catalog', () => proto.runtime.integrations.catalog());
  routes.set('harnessmix/integrations/list', params => proto.runtime.integrations.list(params));
  routes.set('harnessmix/integrations/mcp/save', params => proto.runtime.integrations.save(params));
  routes.set('harnessmix/integrations/mcp/remove', params => proto.runtime.integrations.remove(params));
  routes.set('harnessmix/integrations/skill/change', params => proto.runtime.integrations.skillChange(params));

  routes.set('harnessmix/harness/session-import/sources', () => proto.runtime.history.sources());
  routes.set('harnessmix/harness/session-import/list', params => proto.runtime.history.list(params));
  routes.set('harnessmix/harness/session-import/import', params => proto.runtime.history.import(params));

  routes.set('harnessmix/usage/history', params => proto.runtime.usageHistory.history(params));
  routes.set('harnessmix/usage/summary', () => proto.runtime.usageHistory.summary());

  routes.set('harnessmix/health/snapshot', () => proto.runtime.health.snapshot());
  routes.set('harnessmix/health/refresh', () => proto.runtime.health.refreshHarnesses());

  routes.set('harnessmix/storage/inspect', () => proto.runtime.inspectStorage());
  routes.set('harnessmix/storage/optimize', () => proto.runtime.optimizeStorage());

  // Local pet market (official Codex asar preload + ~/.codex/pets install manager)
  routes.set('harnessmix/pets/catalog', () => proto.pets.catalog());
  routes.set('harnessmix/pets/community', params => proto.pets.community(params));
  routes.set('harnessmix/pets/preview', params => proto.pets.preview(params));
  routes.set('harnessmix/pets/install', params => proto.pets.install(params));
  routes.set('harnessmix/pets/uninstall', params => proto.pets.uninstall(params));
  routes.set('harnessmix/pets/selection', () => proto.pets.selection());
  routes.set('harnessmix/pets/select', params => proto.pets.select(params));

  routes.set('harness-mix/runtime/inspect', () => ({
    owner: 'harness-mix',
    runtime: 'src/main/host/runtime.js',
    core: 'src/main/protocol-core/protocol-core.js',
    threads: proto.runtime.threads.length,
    codex: {
      mode: 'official-direct',
      managedRoute: 'codex-harness',
    },
  }));

  const versionHandler = () => ({ version: readPackageVersion('0.0.0') });
  routes.set('harnessmix/runtime/version', versionHandler);
  routes.set('harness-mix/runtime/version', versionHandler);

  routes.set('harnessmix/update/check', async () => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    const currentVersion = readPackageVersion();
    const channel = detectChannel(REPO_ROOT);
    let latestVersion = currentVersion;
    let updateAvailable = false;
    let checkError = null;

    if (channel === 'git') {
      try {
        const remote = await remoteState(REPO_ROOT, makeGit(REPO_ROOT, asyncRun()));
        if (remote.state === 'available') {
          updateAvailable = true;
          latestVersion = `${currentVersion}+git.${remote.remote.slice(0, 7)}`;
        }
      } catch (err) {
        checkError = err.message;
      }
    } else {
      try {
        const fetched = await fetchLatestVersion({
          registry: await resolveRegistry({ run: asyncRun() }),
          dataDir,
          timeoutMs: 6000,
        });
        if (fetched) {
          latestVersion = fetched;
          updateAvailable = compareVersions(latestVersion, currentVersion) > 0;
        }
      } catch (err) {
        checkError = err.message;
      }
    }

    return {
      currentVersion,
      installation: channel === 'npm' ? 'npm' : 'windows-installer',
      latestVersion,
      updateAvailable,
      installationAvailable: true,
      releaseNotes: updateAvailable ? `发现新版本 ${latestVersion}，支持自动快进更新与安全回滚。` : null,
      releaseNotesUrl: `https://github.com/emo-xiaoyu/harness-mix/releases/tag/v${currentVersion}`,
      status: null,
      error: checkError ? `更新检查失败: ${checkError.slice(0, 450)}` : null,
    };
  });

  routes.set('harnessmix/update/start', () => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    const channel = detectChannel(REPO_ROOT);
    const currentVersion = readPackageVersion();
    const installation = channel === 'npm' ? 'npm' : 'windows-installer';
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const fd = fs.openSync(path.join(dataDir, 'update.log'), 'a');
      try {
        const helper = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'native-update.cjs')], {
          stdio: ['ignore', fd, fd],
          detached: true,
          windowsHide: true,
          env: process.env,
        });
        helper.unref();
      } finally {
        fs.closeSync(fd);
      }
      return {
        status: { version: currentVersion, installation, phase: 'installing', updatedAt: Date.now(), error: null },
      };
    } catch (err) {
      return {
        status: {
          version: currentVersion,
          installation,
          phase: 'failed',
          updatedAt: Date.now(),
          error: `无法启动更新助手：${err.message}`.slice(0, 450),
        },
      };
    }
  });

  routes.set('harnessmix/update/status', () => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    const state = readState(dataDir);
    const channel = detectChannel(REPO_ROOT);
    const currentVersion = readPackageVersion();
    if (state.phase && state.phase !== 'idle') {
      return {
        status: {
          version: state.pendingVersion || state.appliedVersion || currentVersion,
          installation: channel === 'npm' ? 'npm' : 'windows-installer',
          phase: state.phase === 'applying' ? 'installing' : 'succeeded',
          updatedAt: state.appliedAt || Date.now(),
          error: null,
        },
      };
    }
    return { status: null };
  });
}

module.exports = { registerSystemRoutes };
