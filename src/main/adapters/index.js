'use strict';

const pi = require('./pi');
const dsh = require('./dsh');
const claude = require('./claude');
const codex = require('./codex');
const antigravity = require('./antigravity');
const opencode = require('./opencode');
const grok = require('./grok');
const omp = require('./omp');
const openclaw = require('./openclaw');
const hermes = require('./hermes');
const qoder = require('./qoder');
const codebuddy = require('./codebuddy');
const zcode = require('./zcode');
const trae = require('./trae');
const kiro = require('./kiro');
const cursor = require('./cursor');
const cline = require('./cline');
const kimi = require('./kimi');
const {
  CUSTOM_ACP_PRESETS,
  createCustomAcpAdapter,
  loadCustomAcpConfigs,
} = require('./transports/acp-registry');

/**
 * Adapter 注册表（ACP-First 分层）：
 * - ACTIVE_REGISTRY（6 个主力核心引擎）：Antigravity、Pi、Oh My Pi、DeepSeek Harness、Claude Code、Codex CLI
 *   （其中官方 Codex 账号与线程始终走受保护原生直连通道，不经 Sidecar 接管）
 * - FROZEN_REGISTRY（12 个轻量兼容引擎）：按需维护兼容基线，默认在 UI 折叠收纳，并支持用户通过声明式 ACP 注册表扩展
 */
const ACTIVE_REGISTRY = [antigravity, pi, omp, dsh, claude, codex];
const FROZEN_REGISTRY = [opencode, grok, openclaw, hermes, qoder, codebuddy, zcode, trae, kiro, cursor, cline, kimi];
const ACTIVE_SET = new Set(ACTIVE_REGISTRY);
const REGISTRY = [...ACTIVE_REGISTRY, ...FROZEN_REGISTRY];
const ACTIVE_HARNESS_IDS = ACTIVE_REGISTRY.map(module => module.manifest.id);
const FROZEN_HARNESS_IDS = FROZEN_REGISTRY.map(module => module.manifest.id);

const ACP_PROTOCOL_MODES = Object.freeze({
  codex: 'hybrid-bridge',
  antigravity: 'native-acp',
  dsh: 'native-acp',
  omp: 'native-acp',
  claude: 'hybrid-bridge',
  pi: 'hybrid-bridge',
});

function disabledHarnessIds(env = process.env) {
  const raw = String(env.HARNESSMIX_DISABLED_HARNESSES || '');
  return new Set(raw.split(/[\s,]+/).map(id => id.trim().toLowerCase()).filter(Boolean));
}

function isHarnessDisabled(module, disabled) {
  if (!disabled.size) return false;
  const ids = [module.manifest?.id, ...(module.manifest?.aliases || [])].filter(Boolean);
  return ids.some(id => disabled.has(id.toLowerCase()));
}

function buildAdapters(emit, env = process.env, { dataDir } = {}) {
  const disabled = disabledHarnessIds(env);
  const primaryOnly = env.HARNESSMIX_PRIMARY_ONLY === '1';
  const baseModules = primaryOnly ? ACTIVE_REGISTRY : REGISTRY;

  const built = baseModules
    .filter(module => !isHarnessDisabled(module, disabled))
    .map(moduleRef => {
      const isPrimary = ACTIVE_SET.has(moduleRef);
      const maintenance = isPrimary ? 'active' : 'frozen';
      const tier = isPrimary ? 'primary' : 'compat';
      const acpProtocolMode = moduleRef.manifest.acpProtocolMode
        || ACP_PROTOCOL_MODES[moduleRef.manifest.id]
        || 'custom-acp';
      const adapter = moduleRef.create(emit);
      adapter.manifest = {
        ...moduleRef.manifest,
        tier,
        maintenance,
        acpProtocolMode,
      };
      return adapter;
    });

  // Merge user-defined declarative custom ACP adapters (skipped if id collides with built-in)
  const existingIds = new Set(built.map(a => a.manifest.id));
  const customConfigs = loadCustomAcpConfigs(dataDir || env.HARNESSMIX_DATA_DIR);
  for (const cfg of customConfigs) {
    if (!cfg.enabled || existingIds.has(cfg.id) || disabled.has(cfg.id)) continue;
    try {
      const mod = createCustomAcpAdapter(cfg);
      const adapter = mod.create(emit);
      adapter.manifest = { ...mod.manifest };
      built.push(adapter);
      existingIds.add(cfg.id);
    } catch {
      // Ignore malformed custom ACP entry so built-in adapters still load cleanly
    }
  }
  return built;
}

module.exports = {
  buildAdapters,
  disabledHarnessIds,
  isHarnessDisabled,
  ACTIVE_HARNESS_IDS,
  FROZEN_HARNESS_IDS,
  CUSTOM_ACP_PRESETS,
};
