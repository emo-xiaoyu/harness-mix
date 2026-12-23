const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const { nativePaths, nativeEnvironment, saveNativeSettings } = require('./config');
const { runUpdateFlow, reexecLauncher } = require('./updater');
const { markBootOk, pidAlive } = require('./update-state');
const { inspectPosix, assertDesktopStopped } = require('./platform');
const {
  evaluateDesktopCompatibility,
  enforceDesktopCompatibility,
} = require('./compatibility');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const LIVE_HOST_HEARTBEAT_MS = 15000;

function isCodexTaskEnvironment(env = process.env) {
  return Boolean(
    env.CODEX_THREAD_ID ||
    env.CODEX_SESSION_ID ||
    env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE === 'Codex Desktop'
  );
}

function readLiveHostInstance(dataDir, {
  now = Date.now(),
  isPidAlive = pidAlive,
  maxAgeMs = LIVE_HOST_HEARTBEAT_MS,
} = {}) {
  try {
    const instance = JSON.parse(fs.readFileSync(path.join(dataDir, 'runtime', 'instance.json'), 'utf8'));
    const age = now - Number(instance.beatAt || 0);
    if (
      instance.mode !== 'native-host' ||
      !Number.isInteger(instance.pid) ||
      instance.pid <= 0 ||
      age < 0 ||
      age > maxAgeMs ||
      !isPidAlive(instance.pid)
    ) return null;
    return instance;
  } catch {
    return null;
  }
}

function cacheCodexRuntime(resources, cache) {
  fs.mkdirSync(cache, { recursive: true });
  // The CLI resolves helper executables next to itself, including code mode.
  // Repair existing caches as well as preparing a new version.
  for (const entry of fs.readdirSync(resources, { withFileTypes: true })) {
    if (!entry.isFile() || !/^(?:codex(?:-.+)?|rg)\.exe$/i.test(entry.name)) continue;
    const source = path.join(resources, entry.name);
    const destination = path.join(cache, entry.name);
    if (!fs.existsSync(destination) || fs.statSync(destination).size !== fs.statSync(source).size) {
      fs.copyFileSync(source, destination);
    }
  }
  return path.join(cache, 'codex.exe');
}

// PowerShell 7 (pwsh.exe) is preferred but not preinstalled on stock Windows;
// fall back to Windows PowerShell 5.1 — Get-AppxPackage/Get-CimInstance work in
// both. Only a missing binary (ENOENT) falls through: a failed command must
// surface, not silently retry in the other shell.
function powershell(source) {
  const args = ['-NoLogo', '-NoProfile', '-Command', source];
  let lastError = null;
  for (const bin of ['pwsh.exe', 'powershell.exe']) {
    try {
      return execFileSync(bin, args, { encoding: 'utf8', windowsHide: true, timeout: 20000 }).trim();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      lastError = error;
    }
  }
  throw new Error(`未找到可用的 PowerShell（pwsh.exe / powershell.exe）：${lastError.message}`);
}

// Match the verified installation executable; never terminate unrelated apps.
function stopDesktopProcesses(installation) {
  if (process.platform !== 'win32') return assertDesktopStopped(installation);
  const target = installation.executable.replace(/'/g, "''");
  powershell(`Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${target}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
}

// Reports a live host instance and reaps leftovers from crashed or force-killed
// sessions before a new desktop is activated. Only processes that belong to this
// project (shim binary path or our known entry scripts) are touched.
function sweepLeftovers(root, dataDir) {
  if (process.platform !== 'win32') return;
  try {
    const instanceFile = path.join(dataDir, 'runtime', 'instance.json');
    let instance = null;
    try { instance = JSON.parse(fs.readFileSync(instanceFile, 'utf8')); } catch { /* no live instance record */ }
    if (instance && instance.pid && pidAlive(instance.pid) && Date.now() - Number(instance.beatAt || 0) < 30000) {
      console.warn(`[Harness Mix] 另一宿主实例（pid ${instance.pid}）心跳仍在；继续清扫其残留。`);
    }
    const shimDir = path.join(root, 'output', 'native-build').replace(/'/g, "''");
    const query = `Get-CimInstance Win32_Process | Where-Object { ($_.ExecutablePath -like '${shimDir}\\harness-mix-*.exe') -or ($_.Name -eq 'node.exe' -and ($_.CommandLine -like '*native-host.cjs*' -or $_.CommandLine -like '*desktop-controller.mjs*')) } | Select-Object -ExpandProperty ProcessId`;
    const output = powershell(query);
    const start = Date.now();
    const pids = output.split(/\s+/)
      .map(value => Number.parseInt(value, 10))
      .filter(pid => Number.isInteger(pid) && pid > 0 && pid !== process.pid && pid !== process.ppid);
    for (const pid of pids) spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    if (pids.length) console.log(`[Harness Mix] 启动前清扫残留进程 ${pids.length} 个（${Date.now() - start}ms）`);
  } catch (error) {
    console.warn(`[Harness Mix] 残留进程清扫失败（不影响启动）：${error.message}`);
  }
}

// Stream a file into a sha256 digest. Avoids loading multi-hundred-MB binaries
// into a single buffer via Buffer.allocUnsafe, which Node rejects with
// ERR_MEMORY_ALLOCATION_FAILED on 64-bit Windows once the file outgrows the
// internal pool size (Codex Desktop's bundled codex.exe is ~295 MB).
function sha256OfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1 << 20 });
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}
async function inspect() {
  if (process.platform !== 'win32') return inspectPosix();
  const installation = JSON.parse(powershell("$p = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1; if (-not $p) { throw 'Codex Desktop not installed' }; $m = Get-AppxPackageManifest $p; @{ root=$p.InstallLocation; fullName=$p.PackageFullName; appId=($p.PackageFamilyName + '!' + @($m.Package.Applications.Application)[0].Id); version=$p.Version.ToString() } | ConvertTo-Json -Compress"));
  const packaged = path.join(installation.root, 'app/resources/codex.exe');
  if (!fs.existsSync(packaged)) throw new Error('Packaged Codex CLI not found');
  // An executable outside WindowsApps avoids package ACL/activation constraints.
  const digest = (await sha256OfFile(packaged)).slice(0, 16);
  const cache = path.join(process.env.LOCALAPPDATA, 'Harness Mix/codex', digest);
  const stock = cacheCodexRuntime(path.dirname(packaged), cache);
  return { ...installation, stock, executable: path.join(installation.root, 'app/ChatGPT.exe') };
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
async function launch(args = []) {
  const root = REPO_ROOT;
  const flags = new Set(args);
  const unknown = args.filter(arg => !['--check', '--update', '--no-update', '--restart'].includes(arg));
  if (unknown.length) throw new Error('Unsupported Launcher arguments');
  const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
  if (!flags.has('--check') && isCodexTaskEnvironment()) {
    throw new Error('拒绝从 Codex 任务内部启动或重启 Harness Mix：这会终止当前 Codex Desktop 和正在执行的任务。请在 Codex 外部终端运行 Start-Codex.cmd 或 npm start。');
  }
  if (flags.has('--update')) {
    const outcome = await runUpdateFlow({
      root, dataDir, mode: 'apply', completePendingBuild: true,
      stopDesktop: async () => stopDesktopProcesses(await inspect()),
    });
    if (outcome.updated || outcome.repaired || outcome.rolledBack) {
      console.log('[Harness Mix] 更新流程完成，重新运行 npm start 生效。');
    }
    return;
  }
  if (!flags.has('--check') && !flags.has('--restart')) {
    const live = readLiveHostInstance(dataDir);
    if (live) {
      console.log(`[Harness Mix] 已在运行（Host PID ${live.pid}）；不会重启当前 Codex Desktop。需要显式重启时使用 npm start -- --restart。`);
      return;
    }
  }
  const installation = await inspect();
  const compatibility = installation.version === 'unknown'
    ? { state: 'unverified', desktopVersion: 'unknown', evidence: null }
    : evaluateDesktopCompatibility(installation.version);
  const paths = nativePaths();
  for (const [name, file] of Object.entries(paths)) {
    if (name !== 'shim' && !fs.existsSync(file)) throw new Error(`Missing ${file}; run npm run build:native`);
  }
  if (flags.has('--check')) {
    console.log(`platform=${process.platform}\narchitecture=${process.arch}\ndesktop_version=${installation.version}\ndesktop_compatibility=${compatibility.state}\ndesktop_evidence=${compatibility.evidence?.level || 'none'}\nexecutable_codex_cli=${installation.stock}\ncodex_mode=official-direct\ncodex_managed_route=codex-harness\nlauncher=${paths.cli}\nsidecar=${paths.wrapper}\nruntime=${paths.runtime}\nrenderer=${paths.renderer}\ncore=src/main/protocol-core`);
    return;
  }
  const skipUpdate = flags.has('--no-update') || process.env.HARNESS_MIX_AUTO_UPDATE === '0';
  if (!skipUpdate) {
    const outcome = await runUpdateFlow({
      root, dataDir, mode: 'apply', completePendingBuild: true,
      stopDesktop: async () => stopDesktopProcesses(installation),
    });
    if (outcome.restartRequired) {
      if (process.env.HARNESS_MIX_UPDATED === '1') throw new Error('更新后重启循环，已停止：请手动运行 npm run check:native 检查安装');
      console.log('[Harness Mix] 代码已更新，重新加载启动器…');
      process.exitCode = await reexecLauncher(root, args);
      return;
    }
  }
  enforceDesktopCompatibility(compatibility);
  if (compatibility.state !== 'verified') {
    console.warn(`[Harness Mix] Codex Desktop ${installation.version} compatibility is ${compatibility.state}; protocol checks continue, but full restarted Desktop acceptance is not recorded.`);
  }
  const env = nativeEnvironment();
  // Retire the previous runtime first: it still holds the data directory open
  // and would otherwise write over live sessions and accounts.
  console.log('[Harness Mix] Restarting Codex Desktop: official Codex direct + Harness Mix sidecar routes.');
  stopDesktopProcesses(installation);
  await new Promise(resolve => setTimeout(resolve, 1000));
  sweepLeftovers(root, dataDir);
  saveNativeSettings(env);
  const port = await freePort();
  const attachmentPort = await freePort();
  const nonce = crypto.randomBytes(16).toString('hex');
  const overrides = { CODEX_CLI_PATH: installation.stock };
  const block = Buffer.from(Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join('\0') + '\0\0', 'utf16le').toString('base64');
  let desktop;
  let pid;
  if (process.platform === 'win32') {
    pid = execFileSync(paths.activation, [installation.fullName, installation.appId, block, `--remote-debugging-port=${port}`], { encoding: 'utf8', windowsHide: true }).trim();
  } else {
    // 红线：官方 Codex Desktop 绝不继承 HARNESS_MIX_* / HARNESSMIX_* 环境变量，
    // 否则官方 app-server 及其所有官方线程都会被注入外部配置与重定向变量。
    const officialDesktopEnv = { ...process.env };
    for (const key of Object.keys(officialDesktopEnv)) {
      if (key === 'CODEX_CLI_PATH' || key.startsWith('HARNESSMIX_') || key.startsWith('HARNESS_MIX_')) {
        delete officialDesktopEnv[key];
      }
    }
    desktop = spawn(installation.executable, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'],
      { env: { ...officialDesktopEnv, ...overrides }, stdio: 'ignore' });
    await new Promise((resolve, reject) => { desktop.once('spawn', resolve); desktop.once('error', reject); });
    pid = desktop.pid;
  }
  // 不把 CDP 端口写进终端日志：本机其他会话的低权限进程可读终端缓冲，端口 +
  // 无鉴权 DevTools 端点 = 渲染进程完全接管。controller 侧有 loopback 白名单兜底。
  console.log(`[Harness Mix] Desktop PID ${pid} started; CDP endpoint bound to loopback only.`);
  // Controller 日志落文件而非继承 launcher 的 stdio：launcher 刻意不驻留（见下），
  // 一旦其管道关闭，controller 任何 console 输出都会 EPIPE 崩溃 —— 恢复失败的
  // console.error 恰好是最常触发的写入口。文件日志同时保留了诊断能力。
  const controllerLogPath = path.join(dataDir, 'logs', 'controller.log');
  fs.mkdirSync(path.dirname(controllerLogPath), { recursive: true });
  const controllerLogFd = fs.openSync(controllerLogPath, 'a');
  // detached：controller 脱离 launcher 的控制台/进程组 —— 终端关闭或任务树回收
  // 都不得连带杀掉它（launcher 刻意不驻留，controller 必须以守护进程方式存活）
  const controller = spawn(process.execPath, [paths.controller, '--renderer-cdp-endpoint', `http://127.0.0.1:${port}`,
    '--renderer', paths.renderer, '--default-agent', 'codex', '--attachment-port', String(attachmentPort), '--attachment-nonce', nonce],
  { env: { ...env, HARNESSMIX_STOCK_CODEX_PATH: installation.stock, HARNESSMIX_SIDECAR_SCRIPT: paths.wrapper },
    stdio: ['ignore', controllerLogFd, controllerLogFd], windowsHide: true, detached: true });
  controller.unref();
  controller.on('error', error => { console.error(error.message); process.exitCode = 1; });
  controller.on('exit', code => { process.exitCode = code || 0; });
  if (desktop) {
    desktop.once('exit', () => controller.kill('SIGTERM'));
    // The GUI may remain open after controller failure; do not hold the launcher alive.
    controller.once('exit', () => desktop.unref());
    const stop = () => { controller.kill('SIGTERM'); desktop.kill('SIGTERM'); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
  // A healthy boot = the controller still alive after 20s; then a freshly applied
  // update is marked good and the crash-loop counter resets.
  const bootTimer = setTimeout(() => { if (controller.exitCode === null) markBootOk(dataDir); }, 20000);
  controller.on('exit', () => clearTimeout(bootTimer));
  return controller;
}
module.exports = {
  inspect,
  launch,
  cacheCodexRuntime,
  isCodexTaskEnvironment,
  readLiveHostInstance,
  stopDesktopProcesses,
};
