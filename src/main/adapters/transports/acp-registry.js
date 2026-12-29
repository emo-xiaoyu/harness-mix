'use strict';

// Declarative ACP-First Registry & Custom ACP Adapter Factory.
// Allows any standard ACP CLI agent to register with command + args metadata
// without writing a bespoke adapter module, plus live ACP initialize probing.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { JsonlProcess, cliSpawn } = require('../../host/jsonl');
const { acpAdapter } = require('../acp');

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

const CUSTOM_ACP_PRESETS = Object.freeze([
  {
    presetId: 'kimi-acp',
    id: 'kimi-acp',
    name: 'Kimi CLI (ACP)',
    command: 'kimi',
    args: ['acp'],
    description: '通过标准 ACP 协议直连 Moonshot Kimi CLI',
    installCommand: 'uv tool install kimi-cli',
  },
  {
    presetId: 'qwen-acp',
    id: 'qwen-acp',
    name: 'Qwen Code (ACP)',
    command: 'qwen',
    args: ['--acp'],
    description: '通过标准 ACP 协议直连 Qwen Code CLI',
    installCommand: 'npm install -g @qwen-code/qwen-code',
  },
  {
    presetId: 'goose-acp',
    id: 'goose-acp',
    name: 'Goose (ACP)',
    command: 'goose',
    args: ['acp'],
    description: '通过标准 ACP 协议直连 Goose 本地智能体',
    installCommand: 'brew install block-goose-cli',
  },
  {
    presetId: 'augment-acp',
    id: 'augment-acp',
    name: 'Augment CLI (ACP)',
    command: 'auggie',
    args: ['--acp'],
    description: '通过标准 ACP 协议直连 Augment Code CLI',
    installCommand: 'npm install -g @augmentcode/auggie',
  },
  {
    presetId: 'cline-acp',
    id: 'cline-acp',
    name: 'Cline (ACP)',
    command: 'cline',
    args: ['--acp'],
    description: '通过标准 ACP 协议直连 Cline CLI',
    installCommand: 'npm install -g cline',
  },
]);

function normalizeCustomAcpConfig(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid custom ACP config');
  const id = String(raw.id || '').trim().toLowerCase();
  if (!SLUG_RE.test(id)) throw new Error('Custom ACP id must be 2..48 lowercase slug characters');
  const command = String(raw.command || '').trim();
  if (!command) throw new Error('Custom ACP command is required');
  const args = Array.isArray(raw.args) ? raw.args.map(a => String(a)) : ['--acp'];
  return {
    id,
    name: String(raw.name || id).trim().slice(0, 80),
    command,
    args,
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 240) : '',
    installCommand: typeof raw.installCommand === 'string' ? raw.installCommand.trim().slice(0, 240) : '',
    enabled: raw.enabled !== false,
  };
}

function createCustomAcpAdapter(rawConfig) {
  const cfg = normalizeCustomAcpConfig(rawConfig);
  const built = acpAdapter({
    id: cfg.id,
    name: cfg.name,
    bin: cfg.command,
    args: cfg.args,
    requestTimeoutMs: 25_000,
  });
  built.manifest = {
    ...built.manifest,
    tier: 'compat',
    maintenance: 'custom',
    acpProtocolMode: 'custom-acp',
    isCustomAcp: true,
    acpCommand: cfg.command,
    acpArgs: cfg.args,
    description: cfg.description,
    installCommand: cfg.installCommand,
  };
  return built;
}

async function probeAcpHandshake({ command, args = ['--acp'], cwd = os.tmpdir(), timeoutMs = 10_000 } = {}) {
  const cmd = String(command || '').trim();
  if (!cmd) return { ok: false, error: 'Missing command' };
  const cli = cliSpawn(cmd, Array.isArray(args) ? args : ['--acp']);
  const startedAt = Date.now();
  let proc = null;
  let timer = null;
  try {
    proc = new JsonlProcess(cli.command, cli.args, { cwd }, {
      onDiagnostic: () => {},
      onEvent: () => {},
    });
    const init = await Promise.race([
      proc.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'harness-mix', version: '0.5.0' },
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`ACP initialize timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      protocolVersion: init?.protocolVersion ?? 1,
      agentInfo: init?.agentInfo ?? null,
      agentCapabilities: init?.agentCapabilities ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (timer) clearTimeout(timer);
    try { proc?.stop(); } catch { /* ignore */ }
  }
}

function configFileFor(dataDir) {
  return path.join(dataDir, 'custom-acp-agents.json');
}

function loadCustomAcpConfigs(dataDir) {
  if (!dataDir) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(configFileFor(dataDir), 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw.map(entry => {
      try { return normalizeCustomAcpConfig(entry); } catch { return null; }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

function saveCustomAcpConfigs(dataDir, configs) {
  if (!dataDir) throw new Error('Missing data directory');
  const normalized = (configs || []).map(normalizeCustomAcpConfig);
  fs.mkdirSync(dataDir, { recursive: true });
  const file = configFileFor(dataDir);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(normalized, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return normalized;
}

module.exports = {
  CUSTOM_ACP_PRESETS,
  normalizeCustomAcpConfig,
  createCustomAcpAdapter,
  probeAcpHandshake,
  loadCustomAcpConfigs,
  saveCustomAcpConfigs,
};
