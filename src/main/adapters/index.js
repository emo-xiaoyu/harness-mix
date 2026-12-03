const pi = require("./pi");
const dsh = require("./dsh");
const claude = require("./claude");
const codex = require("./codex");
const antigravity = require("./antigravity");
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

/**
 * Adapter 注册表：Manifest + 工厂 + Adapter + Session。
 * 维护分层：
 * - ACTIVE_REGISTRY（6 个主力持续升级维护）：Antigravity、Pi、Oh My Pi、DeepSeek Harness、Claude Code、Codex CLI
 * - FROZEN_REGISTRY（12 个兼容保留·版本冻结）：其余 12 个仅维持当前兼容基线，不再跟进上游升级
 */
const ACTIVE_REGISTRY = [antigravity, pi, omp, dsh, claude, codex];
const FROZEN_REGISTRY = [opencode, grok, openclaw, hermes, qoder, codebuddy, zcode, trae, kiro, cursor, cline, kimi];
const ACTIVE_SET = new Set(ACTIVE_REGISTRY);
const REGISTRY = [...ACTIVE_REGISTRY, ...FROZEN_REGISTRY];
const ACTIVE_HARNESS_IDS = ACTIVE_REGISTRY.map((module) => module.manifest.id);
const FROZEN_HARNESS_IDS = FROZEN_REGISTRY.map((module) => module.manifest.id);

// HARNESSMIX_DISABLED_HARNESSES（设置文件持久化，逗号/空格分隔）：按 id 或别名
// 整体摘除对应适配器——Host 的启动探测、配额、模型目录、健康刷新、账号列表都
// 不再拉起其 CLI。典型场景：antigravity 登录态损坏时 agy 每次被拉起都会弹
// 浏览器 OAuth 登录页，用户明确要求关闭时用此开关，删掉设置即可恢复。
function disabledHarnessIds(env = process.env) {
  const raw = String(env.HARNESSMIX_DISABLED_HARNESSES || '');
  return new Set(raw.split(/[\s,]+/).map((id) => id.trim().toLowerCase()).filter(Boolean));
}

function isHarnessDisabled(module, disabled) {
  if (!disabled.size) return false;
  const ids = [module.manifest?.id, ...(module.manifest?.aliases || [])].filter(Boolean);
  return ids.some((id) => disabled.has(id.toLowerCase()));
}

function buildAdapters(emit, env = process.env) {
  const disabled = disabledHarnessIds(env);
  return REGISTRY
    .filter((module) => !isHarnessDisabled(module, disabled))
    .map(({ manifest, create }) => {
      const moduleRef = REGISTRY.find((m) => m.manifest === manifest);
      const maintenance = ACTIVE_SET.has(moduleRef) ? 'active' : 'frozen';
      const stampedManifest = { ...manifest, maintenance };
      const adapter = create(emit);
      adapter.manifest = stampedManifest;
      return adapter;
    });
}

module.exports = { buildAdapters, disabledHarnessIds, isHarnessDisabled, ACTIVE_HARNESS_IDS, FROZEN_HARNESS_IDS };
