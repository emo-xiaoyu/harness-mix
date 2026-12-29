'use strict';

const { exec } = require('node:child_process');
const { getHarnessSvg } = require('../icons');
const { projectAccountCredits } = require('../usage');
const { nativeEnvironment } = require('../config');
const {
  CUSTOM_ACP_PRESETS,
  createCustomAcpAdapter,
  probeAcpHandshake,
  loadCustomAcpConfigs,
  saveCustomAcpConfigs,
} = require('../../adapters/transports/acp-registry');
const {
  ALIASES,
  HARNESS_INSTALL_COMMANDS,
  HARNESS_AUTH_INFO,
  externalId,
  protocolModeFor,
} = require('../harness-meta');

function registerAccountAndHarnessRoutes(routes, proto) {
  routes.set('harnessmix/account/list', () => proto.codexAccounts.list(false));
  routes.set('harnessmix/account/refresh', () => proto.codexAccounts.list(true));
  routes.set('harnessmix/account/create', params => proto.codexAccounts.create(params.label));
  routes.set('harnessmix/account/delete', params => proto.codexAccounts.delete(params.accountId));
  routes.set('harnessmix/account/activate', params => proto.codexAccounts.activate(params.accountId));
  routes.set('harnessmix/account/usage/inspect', params => proto.codexAccounts.usage(params.accountId));
  routes.set('harnessmix/account/login/start', params => proto.codexAccounts.startLogin(params.accountId));
  routes.set('harnessmix/account/login/cancel', params => proto.codexAccounts.cancelLogin(params.loginId));
  routes.set('harnessmix/account/logout', async () => {
    if (!proto.requestOfficial) throw new Error('Official Codex logout is unavailable');
    await proto.requestOfficial('account/logout', undefined);
    return proto.codexAccounts.signedOutOfficial();
  });
  routes.set('harnessmix/account/rate-limit-reset/consume', params => proto.codexAccounts.consumeReset(params.accountId, params.idempotencyKey));

  routes.set('harnessmix/harness/account/login', params => {
    const extId = params.harnessId;
    const meta = HARNESS_AUTH_INFO[extId] || HARNESS_AUTH_INFO[ALIASES[extId]];
    const cmd = meta?.loginCommand;
    if (!cmd) throw new Error(`Harness ${extId} 暂不支持命令行直接登录，请参考凭据配置指引进行配置`);
    const title = `登录 ${meta.name || extId}`;
    const execCmd = `cmd.exe /c start "${title}" cmd.exe /k "echo 正在为 ${meta.name} 启动登录认证... && echo 执行命令: ${cmd} && echo. && ${cmd} && echo. && echo [Harness Mix] 登录操作已完成，请关闭此窗口并返回 Harness Mix 刷新状态"`;
    exec(execCmd, { windowsHide: false });
    return { success: true, command: cmd };
  });

  routes.set('harnessmix/harness/accounts/list', async () => {
    const accounts = [];
    for (const adapter of proto.runtime.adapters.values()) {
      const id = adapter.manifest.id;
      const extId = externalId(id);
      const meta = HARNESS_AUTH_INFO[extId] || HARNESS_AUTH_INFO[id] || { name: adapter.manifest.name };
      const isAvailable = !!proto.runtime.status[id]?.available;

      let email;
      let label = meta.label;
      let plan = meta.plan;
      let credits;
      let status = isAvailable ? 'ready' : 'not_installed';

      if (typeof adapter.inspectAccount === 'function') {
        try {
          const raw = await Promise.race([
            Promise.resolve().then(() => adapter.inspectAccount()),
            new Promise(resolve => setTimeout(() => resolve(null), 5_000)),
          ]);
          if (raw && typeof raw === 'object') {
            if (raw.email && typeof raw.email === 'string') email = raw.email.trim();
            if (raw.label && typeof raw.label === 'string') label = raw.label.trim();
            if (raw.plan && typeof raw.plan === 'string') plan = raw.plan.trim();
            if (raw.credits) credits = projectAccountCredits(raw.credits) || undefined;
            status = 'ready';
          }
        } catch {
          // keep default
        }
      }

      if (!email) {
        if (id === 'codex') {
          status = 'ready';
          email = 'Codex Desktop 会话已就绪';
        } else if (id === 'dsh') {
          if (process.env.DEEPSEEK_API_KEY) { status = 'ready'; email = 'API Key (已设置)'; }
          else status = isAvailable ? 'unconfigured' : 'not_installed';
        } else if (id === 'grok') {
          if (process.env.XAI_API_KEY) { status = 'ready'; email = 'xAI API Key (已设置)'; }
          else status = isAvailable ? 'unconfigured' : 'not_installed';
        } else if (id === 'openclaw') {
          if (process.env.OPENCLAW_TOKEN) { status = 'ready'; email = 'Gateway Token (已配置)'; }
          else status = isAvailable ? 'unconfigured' : 'not_installed';
        } else if (!isAvailable) {
          status = 'not_installed';
        }
      }

      accounts.push({
        harnessId: extId,
        harnessName: meta.name || adapter.manifest.name,
        status,
        maintenance: adapter.manifest.maintenance || 'active',
        protocolMode: adapter.manifest.acpProtocolMode || protocolModeFor(extId),
        ...(email ? { email } : {}),
        ...(label ? { label } : {}),
        ...(plan ? { plan } : {}),
        ...(meta.configHint ? { configHint: meta.configHint } : {}),
        ...(meta.loginCommand ? { loginCommand: meta.loginCommand } : {}),
        ...(credits ? { credits } : {}),
      });
    }
    return { accounts };
  });

  routes.set('harnessmix/harness/plugins/list', () => ({
    plugins: proto.runtime.snapshot().adapters.map(a => ({
      id: externalId(a.id),
      name: a.id === 'codex' ? 'Codex（协作）' : a.name,
      version: '0.1.0',
      icon: `data:image/svg+xml;base64,${Buffer.from(getHarnessSvg(a.id)).toString('base64')}`,
    })),
  }));

  routes.set('harnessmix/harness/inspect', params => proto.inspect(params.harnessId));

  routes.set('harnessmix/harness/install', params => {
    const local = ALIASES[params.harnessId] || params.harnessId;
    const entry = HARNESS_INSTALL_COMMANDS[params.harnessId] || HARNESS_INSTALL_COMMANDS[local];
    if (!entry) throw new Error(`No installation command available for harness: ${params.harnessId}`);
    const command = (process.platform === 'win32' ? entry.win32 : entry.default) || entry.default;

    if (params.terminal) {
      const title = `安装 ${params.harnessId}`;
      const cmd = `cmd.exe /c start "${title}" cmd.exe /k "echo 正在安装 ${params.harnessId} (${command})... && ${command} && echo. && echo [Harness Mix] 安装执行完毕，请关闭此窗口并返回 Harness Mix 点击【刷新检测】"`;
      exec(cmd, { windowsHide: false });
      return { success: true, command, stdout: '已在独立终端窗口中启动安装' };
    }

    return new Promise(resolve => {
      exec(command, { timeout: 600000, shell: true, maxBuffer: 10 * 1024 * 1024 }, async (err, stdout, stderr) => {
        const adapter = proto.runtime.adapters.get(local);
        if (adapter) {
          try {
            const inspection = await adapter.inspect();
            proto.runtime.status[local] = inspection;
            if (inspection.available) proto.runtime.catalogs.delete(local);
          } catch (e) {
            proto.runtime.status[local] = { available: false, detail: e.message };
          }
        }
        if (err) {
          resolve({ success: false, command, error: err.message, stdout: stdout?.toString() || '', stderr: stderr?.toString() || '' });
        } else {
          resolve({ success: true, command, stdout: stdout?.toString() || '', stderr: stderr?.toString() || '' });
        }
      });
    });
  });

  const commandsHandler = async params => {
    const commands = await proto.runtime.listCommands({ threadId: params.threadId, harnessId: ALIASES[params.harnessId] || params.harnessId });
    return {
      commands: commands.map(c => ({
        id: c.id,
        invocation: '/' + c.id,
        label: c.label || c.id,
        ...(c.description ? { description: c.description.slice(0, 512) } : {}),
        argumentMode: c.action === 'insert' ? 'text' : 'none',
      })),
    };
  };
  routes.set('harnessmix/harness/commands/inspect', commandsHandler);
  routes.set('harnessmix/thread/commands/inspect', commandsHandler);

  // Declarative custom ACP agent registry management
  routes.set('harnessmix/harness/custom-acp/list', () => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    return {
      agents: loadCustomAcpConfigs(dataDir),
      presets: CUSTOM_ACP_PRESETS,
    };
  });

  routes.set('harnessmix/harness/custom-acp/probe', params => probeAcpHandshake({
    command: params.command,
    args: params.args,
    timeoutMs: params.timeoutMs,
  }));

  routes.set('harnessmix/harness/custom-acp/save', async params => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    const current = loadCustomAcpConfigs(dataDir);
    const mod = createCustomAcpAdapter(params);
    const entry = {
      id: mod.manifest.id,
      name: mod.manifest.name,
      command: mod.manifest.acpCommand,
      args: mod.manifest.acpArgs,
      description: mod.manifest.description || '',
      installCommand: mod.manifest.installCommand || '',
      enabled: params.enabled !== false,
    };
    const next = [...current.filter(item => item.id !== entry.id), entry];
    const saved = saveCustomAcpConfigs(dataDir, next);
    if (entry.enabled && proto.runtime.adapters && !proto.runtime.adapters.has(entry.id)) {
      const adapter = mod.create(event => proto.runtime.applyAdapterEvent?.(event));
      adapter.manifest = { ...mod.manifest };
      proto.runtime.adapters.set(entry.id, adapter);
      proto.runtime.status[entry.id] = await adapter.inspect().catch(err => ({ available: false, detail: err.message }));
    }
    return { agents: saved, saved: entry };
  });

  routes.set('harnessmix/harness/custom-acp/remove', params => {
    const dataDir = nativeEnvironment().HARNESSMIX_DATA_DIR;
    const id = String(params.id || '').trim().toLowerCase();
    const current = loadCustomAcpConfigs(dataDir);
    const saved = saveCustomAcpConfigs(dataDir, current.filter(item => item.id !== id));
    const existing = proto.runtime.adapters?.get(id);
    if (existing?.manifest?.isCustomAcp) {
      proto.runtime.adapters.delete(id);
      delete proto.runtime.status[id];
      proto.runtime.catalogs?.delete(id);
    }
    return { agents: saved };
  });
}

module.exports = { registerAccountAndHarnessRoutes };
