// Child-process lifecycle helpers shared by adapters, host runtime and launcher.
// On Windows a plain child.kill() only terminates the direct child, so CLI
// wrappers (cmd → npm → node) need taskkill /T to reach the whole tree.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');

function descendantPids(rows, root) {
  const children = new Map();
  for (const row of rows.split('\n')) {
    const match = row.trim().match(/^(\d+)\s+(\d+)$/);
    if (!match) continue;
    const pid = Number(match[1]), parent = Number(match[2]);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(pid);
  }
  const result = [], visited = new Set([root]);
  function visit(parent) {
    for (const pid of children.get(parent) || []) {
      if (visited.has(pid) || pid === process.pid) continue;
      visited.add(pid);
      visit(pid);
      result.push(pid);
    }
  }
  visit(root);
  return result;
}

// Force-terminate a process tree. Resolves once the attempt finished; never
// throws and never rejects, so callers can fire-and-forget with `void`.
// `expectedImage`: when provided (Windows), the live process at `pid` must run
// this exact executable before taskkill fires — a delayed kill after the target
// exited can otherwise land on a reused PID and take down an innocent tree.
function terminateTree(pid, { timeoutMs = 5000, expectedImage = null } = {}) {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return Promise.resolve();
  const normalizeImage = value => String(value || '').trim().replace(/\//g, '\\').toLowerCase();
  const wanted = normalizeImage(expectedImage);
  const win32Kill = async () => {
    if (wanted) {
      const actual = await new Promise(resolve => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -Property ExecutablePath).ExecutablePath`],
          { encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 },
          (error, stdout) => resolve(error ? null : String(stdout).trim() || null));
      });
      // 进程已退出(PID 空闲或复用)或换了主程序:都不动手,宁可放过不可错杀
      if (!actual || normalizeImage(actual) !== wanted) return;
    }
    await new Promise(resolve => {
      let settled = false;
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      const timer = setTimeout(() => { try { killer.kill(); } catch { /* ignore */ } done(); }, timeoutMs);
      function done() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      }
      killer.on('error', done);
      killer.on('close', done);
    });
  };
  if (process.platform !== 'win32') {
    return new Promise(resolve => {
      execFile('ps', ['-ax', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, rows) => {
        const descendants = error ? [] : descendantPids(rows, pid);
        for (const target of [...descendants, pid]) {
          try { process.kill(target, 'SIGKILL'); } catch { /* already gone */ }
        }
        resolve();
      });
    });
  }
  return win32Kill().catch(() => {});
}

// Windows console children never inherit the WinINET system proxy: Go CLIs
// (agy, gh, …) only honor HTTP(S)_PROXY env vars, so when harness-mix spawns
// them from a desktop host without proxy env, their OAuth token refresh and
// API traffic black-hole even though the system proxy is up — for agy this
// re-triggers interactive login on every start. Expose the WinINET settings as
// standard proxy env vars; callers merge this into the child env. Explicit
// proxy env on the host wins per variable (only unset variables are filled).
const WININET_INTERNET_SETTINGS_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const SYSTEM_PROXY_ENV_TTL_MS = 5 * 60 * 1000;
const PAC_FETCH_TIMEOUT_MS = 3000;
const PAC_MAX_BYTES = 256 * 1024;
let systemProxyEnvCache = { env: null, at: 0 };

function parseWininetProxyTarget(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (!text.includes('=')) return { http: text, https: text };
  const perScheme = {};
  for (const part of text.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const scheme = part.slice(0, eq).trim().toLowerCase();
    const target = part.slice(eq + 1).trim();
    if (!target) continue;
    if (scheme === 'http' || scheme === 'https' || scheme === 'socks') perScheme[scheme] = target;
  }
  const socks = perScheme.socks ? `socks5://${perScheme.socks.replace(/^socks5:\/\//i, '')}` : null;
  const http = perScheme.http || socks || null;
  const https = perScheme.https || socks || perScheme.http || null;
  return http || https ? { http, https } : null;
}

function withProxyScheme(target) {
  const text = String(target || '').trim();
  if (!text || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  return `http://${text}`;
}

// WinINET's wildcard override list (`127.*`, `*.corp`, `<local>`) is not valid
// NO_PROXY syntax for Go/curl; map the common shapes and pass the rest through.
function parseWininetProxyOverride(raw) {
  const entries = String(raw || '').split(';').map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  if (!entries.length) return null;
  const out = ['localhost', '127.0.0.1', '::1'];
  for (const entry of entries) {
    if (entry === '<local>' || entry === 'localhost' || entry === '127.*') continue;
    if (entry === '10.*') out.push('10.0.0.0/8');
    else if (entry === '192.168.*') out.push('192.168.0.0/16');
    else if (/^172\.(?:1[6-9]|2\d|3[01])\.\*$/.test(entry)) out.push('172.16.0.0/12');
    else if (entry.startsWith('*.')) out.push(entry.slice(1));
    else out.push(entry);
  }
  return [...new Set(out)].join(',');
}

function readWininetProxySettings() {
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', WININET_INTERNET_SETTINGS_KEY],
      { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error || !stdout) return resolve(null);
        const values = {};
        for (const line of String(stdout).split(/\r?\n/)) {
          const match = line.match(/^\s*(ProxyEnable|ProxyServer|ProxyOverride|AutoConfigURL)\s+\S+\s+(.*?)\s*$/);
          if (match) values[match[1]] = match[2];
        }
        resolve(values);
      },
    );
  });
}

// PAC（AutoConfigURL）模式下注册表没有固定 ProxyServer。完整求值 PAC 需要 JS
// 引擎，这里不做：Clash/v2ray 等工具生成的 PAC 几乎都以 `return "PROXY host:port;
// DIRECT"` 收尾，抽取第一个 PROXY/SOCKS5 指令就足够 Go 子进程使用。解析不出任何
// 指令时返回 null，维持不注入的现状。
function parsePacProxyDirectives(raw) {
  const text = String(raw || '');
  const proxy = /\bPROXY\s+([^\s;"]+:\d+)/i.exec(text);
  if (proxy) return { http: proxy[1], https: proxy[1] };
  const socks = /\bSOCKS5?\s+([^\s;"]+:\d+)/i.exec(text);
  if (socks) return { http: `socks5://${socks[1]}`, https: `socks5://${socks[1]}` };
  return null;
}

function fetchPacScript(rawUrl) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    let url;
    try { url = new URL(String(rawUrl || '').trim()); } catch { return done(null); }
    if (url.protocol === 'file:') {
      fs.promises.readFile(url, 'utf8').then(done, () => done(null));
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return done(null);
    const request = (url.protocol === 'https:' ? https : http).get(url, { timeout: PAC_FETCH_TIMEOUT_MS }, (response) => {
      if (response.statusCode !== 200) { response.resume(); return done(null); }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > PAC_MAX_BYTES) { request.destroy(); done(null); return; }
        chunks.push(chunk);
      });
      response.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
      response.on('error', () => done(null));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => done(null));
  });
}

// 宿主已显式设置的代理变量按变量级优先：只补缺失的键（大小写两种写法都视为已
// 设置），而不是之前的存在任意一个代理变量就整体放弃注入——那会把只配了
// HTTP_PROXY、漏配 HTTPS_PROXY 的宿主也变成直连。
function fillProxyEnvGaps(hostEnv, resolved) {
  const present = new Set(Object.keys(hostEnv || {}));
  const out = {};
  for (const [key, value] of Object.entries(resolved || {})) {
    if (present.has(key)) continue;
    const twin = key === key.toUpperCase() ? key.toLowerCase() : key.toUpperCase();
    if (present.has(twin)) continue;
    out[key] = value;
  }
  return out;
}

async function systemProxyEnv() {
  if (process.platform !== 'win32') return {};
  const now = Date.now();
  if (systemProxyEnvCache.env && now - systemProxyEnvCache.at < SYSTEM_PROXY_ENV_TTL_MS) {
    return fillProxyEnvGaps(process.env, systemProxyEnvCache.env);
  }
  const values = await readWininetProxySettings();
  let targets = null;
  if (values && String(values.ProxyEnable || '').trim() === '0x1') {
    targets = parseWininetProxyTarget(values.ProxyServer);
  }
  if (!targets && values?.AutoConfigURL) {
    const pac = await fetchPacScript(values.AutoConfigURL);
    targets = pac ? parsePacProxyDirectives(pac) : null;
  }
  let resolved = {};
  if (targets) {
    if (targets.http) resolved.HTTP_PROXY = resolved.http_proxy = withProxyScheme(targets.http);
    if (targets.https) resolved.HTTPS_PROXY = resolved.https_proxy = withProxyScheme(targets.https);
    const noProxy = parseWininetProxyOverride(values.ProxyOverride);
    if (noProxy) resolved.NO_PROXY = resolved.no_proxy = noProxy;
  }
  systemProxyEnvCache = { env: resolved, at: now };
  return fillProxyEnvGaps(process.env, resolved);
}

module.exports = { terminateTree, descendantPids, systemProxyEnv, parseWininetProxyTarget, parseWininetProxyOverride, parsePacProxyDirectives, fillProxyEnvGaps, withProxyScheme };
