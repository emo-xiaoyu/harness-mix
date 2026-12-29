'use strict';

// Single source of truth for external Harness IDs, routing codecs, install/auth
// metadata, and ACP transport tiers on the native Host boundary.

const ALIASES = Object.freeze({
  workbuddy: 'codebuddy',
  'claude-code': 'claude',
  'deepseek-harness': 'dsh',
  'codex-harness': 'codex',
});

const EXTERNAL_IDS = Object.freeze({
  workbuddy: 'codebuddy',
  claude: 'claude-code',
  dsh: 'deepseek-harness',
  codex: 'codex-harness',
});

const externalId = id => EXTERNAL_IDS[id] || id;
const internalId = id => ALIASES[id] || id;

const NATIVE_ROUTE_HARNESSES = new Set([
  'pi',
  'claude-code',
  'deepseek-harness',
  'antigravity',
  'omp',
  'opencode',
  'grok',
]);

const HARNESS_PROTOCOL_MODES = Object.freeze({
  codex: 'official-direct',
  'codex-harness': 'hybrid-bridge',
  antigravity: 'native-acp',
  dsh: 'native-acp',
  'deepseek-harness': 'native-acp',
  omp: 'native-acp',
  claude: 'hybrid-bridge',
  'claude-code': 'hybrid-bridge',
  pi: 'hybrid-bridge',
});

const protocolModeFor = id => HARNESS_PROTOCOL_MODES[id] || 'custom-acp';

const HARNESS_INSTALL_COMMANDS = Object.freeze({
  qoder: { win32: 'npm install -g @qoder-ai/qodercli', default: 'npm install -g @qoder-ai/qodercli' },
  codex: { win32: 'npm install -g @openai/codex', default: 'npm install -g @openai/codex' },
  'codex-harness': { win32: 'npm install -g @openai/codex', default: 'npm install -g @openai/codex' },
  pi: { win32: 'npm install -g @mariozechner/pi-coding-agent', default: 'npm install -g @mariozechner/pi-coding-agent' },
  'claude-code': { win32: 'npm install -g @anthropic-ai/claude-code', default: 'npm install -g @anthropic-ai/claude-code' },
  'deepseek-harness': { win32: 'pip install deepseek-harness', default: 'pip3 install deepseek-harness' },
  opencode: { win32: 'npm install -g opencode-ai', default: 'npm install -g opencode-ai' },
  grok: { win32: 'powershell -NoProfile -ExecutionPolicy Bypass -Command iex (irm https://x.ai/cli/install.ps1)', default: 'curl -fsSL https://x.ai/cli/install.sh | bash' },
  omp: { win32: 'npm install -g @oh-my-pi/pi-coding-agent', default: 'npm install -g @oh-my-pi/pi-coding-agent' },
  antigravity: { win32: 'powershell -NoProfile -ExecutionPolicy Bypass -Command iex (irm https://antigravity.google/cli/install.ps1)', default: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' },
  openclaw: { win32: 'npm install -g openclaw', default: 'npm install -g openclaw' },
  hermes: { win32: 'pip install hermes-agent', default: 'pip3 install hermes-agent' },
  cline: { win32: 'npm install -g cline', default: 'npm install -g cline' },
});

const HARNESS_AUTH_INFO = Object.freeze({
  codex: { name: 'Codex', plan: 'OpenAI / Codex Desktop', label: 'Codex Desktop 内置登录', loginCommand: 'codex login', configHint: 'Codex 官方桌面客户端内置登录状态' },
  'claude-code': { name: 'Claude Code', plan: 'Anthropic Claude', label: 'Claude Code 授权', loginCommand: 'claude login', configHint: '~/.claude.json 或环境变量 ANTHROPIC_API_KEY' },
  'deepseek-harness': { name: 'DeepSeek Harness', plan: 'DeepSeek API', label: 'DeepSeek API Key', loginCommand: null, configHint: '环境变量 DEEPSEEK_API_KEY' },
  antigravity: { name: 'Antigravity CLI', plan: 'Google Gemini', label: 'Antigravity OAuth 认证', loginCommand: 'agy', configHint: '终端运行 agy 完成 Google OAuth 登录' },
  pi: { name: 'Pi', plan: 'Pi Multi-Provider', label: 'Pi 模型凭据配置', loginCommand: null, configHint: '~/.pi/agent/settings.json 或各模型提供商 API Key' },
  omp: { name: 'Oh My Pi', plan: 'Oh My Pi', label: 'OMP 模型凭据配置', loginCommand: null, configHint: '~/.omp/ 配置文件或各 Provider API 密钥' },
  grok: { name: 'Grok', plan: 'xAI Grok', label: 'Grok 账号认证', loginCommand: 'grok login', configHint: '命令行 grok login 或环境变量 XAI_API_KEY' },
  opencode: { name: 'OpenCode', plan: 'OpenCode Providers', label: 'OpenCode Provider 配置', loginCommand: null, configHint: '~/.opencode/ 配置文件' },
  openclaw: { name: 'OpenClaw', plan: 'OpenClaw Gateway', label: 'OpenClaw Token 认证', loginCommand: null, configHint: '环境变量 OPENCLAW_TOKEN 或 gateway.auth 配置' },
  'kiro-cli': { name: 'Kiro', plan: 'AWS / Kiro CLI', label: 'Kiro CLI 授权', loginCommand: 'kiro auth login', configHint: '命令行 kiro auth login 或 ~/.kiro/ 目录' },
  'cursor-cli': { name: 'Cursor', plan: 'Cursor Account', label: 'Cursor 账号认证', loginCommand: 'cursor-cli auth login', configHint: 'Cursor 客户端或 cursor-cli auth 登录' },
  qoder: { name: 'Qoder', plan: 'Qoder AI', label: 'Qoder CLI 认证', loginCommand: 'qoder auth login', configHint: '命令行 qoder auth login 或 ~/.qoder/ 配置' },
  codebuddy: { name: 'CodeBuddy', plan: 'CodeBuddy AI', label: 'CodeBuddy 账号认证', loginCommand: 'codebuddy login', configHint: '命令行 codebuddy login 或客户端登录' },
  hermes: { name: 'Hermes', plan: 'Nous Hermes', label: 'Hermes Agent 配置', loginCommand: null, configHint: '~/.hermes/ 配置文件或各模型 API Key' },
  zcode: { name: 'ZCode', plan: 'ZCode AI', label: 'ZCode 账号与配置', loginCommand: null, configHint: 'ZCode 客户端或配置文件' },
  trae: { name: 'Trae', plan: 'Trae AI', label: 'Trae 账号与配置', loginCommand: null, configHint: 'Trae 客户端登录状态' },
  cline: { name: 'Cline', plan: 'Cline Providers', label: 'Cline CLI 认证', loginCommand: 'cline auth', configHint: '命令行 cline auth 或 ~/.cline/data 配置' },
  'kimi-code': { name: 'Kimi Code', plan: 'Kimi Code', label: 'Kimi Code 认证', loginCommand: 'kimi login', configHint: '命令行 kimi login；凭据由 Kimi Code 自身管理' },
});

const MODEL_REF_ID = /^[A-Za-z0-9._~-]{1,512}$/;

// Positional suffix contract of the versioned Renderer adapter transport ids.
// Mirrors transportModelId()/decode*TransportModelId() in
// src/native-ui/renderer-extension/src/versioned-renderer-adapter.ts exactly.
const LEGACY_SUFFIX_FIELDS = Object.freeze({
  pi: ['model', 'thinkingOptionId'],
  'claude-code': ['model', 'permissionModeId', 'thinkingOptionId'],
  'deepseek-harness': ['model', 'permissionModeId'],
  antigravity: ['model', 'permissionModeId', 'thinkingOptionId'],
  opencode: ['model', 'permissionModeId', 'thinkingOptionId'],
  grok: ['model', 'permissionModeId', 'thinkingOptionId'],
  omp: ['model', 'thinkingOptionId'],
});

const modelRef = model => ({
  id: Buffer.from(JSON.stringify({ id: model.id, provider: model.provider })).toString('base64url'),
});

const routeModel = harnessId => (NATIVE_ROUTE_HARNESSES.has(harnessId)
  ? `harnessmix/${harnessId}-native`
  : `harnessmix/plugin-v1@${Buffer.from(JSON.stringify({ harnessId })).toString('hex')}`);

function decodePositional(harnessId, fields, parts) {
  const route = { harnessId };
  parts.forEach((part, index) => {
    if (!part) return;
    const field = fields[index];
    if (field === 'model') {
      if (!MODEL_REF_ID.test(part)) throw new Error('Invalid native Harness route');
      route.model = { id: part };
    } else {
      route[field] = part;
    }
  });
  return route;
}

function decodeLegacySuffix(harnessId, suffix) {
  const fields = LEGACY_SUFFIX_FIELDS[harnessId];
  const parts = suffix.split('@');
  if (parts.length > 3) throw new Error('Invalid native Harness route');
  if (harnessId === 'omp' && parts.length === 3) {
    return decodePositional(harnessId, ['model', 'permissionModeId', 'thinkingOptionId'], parts);
  }
  if (parts.length > fields.length) throw new Error('Invalid native Harness route');
  return decodePositional(harnessId, fields, parts);
}

function decodeRoute(model) {
  if (typeof model !== 'string') return null;
  if (model.startsWith('harnessmix/plugin-v1@')) {
    const hex = model.slice('harnessmix/plugin-v1@'.length);
    if (model.length > 4096 || !/^(?:[a-f0-9]{2})+$/.test(hex)) throw new Error('Invalid native Harness route');
    const route = JSON.parse(Buffer.from(hex, 'hex').toString());
    if (!route.harnessId || route.harnessId === 'codex') throw new Error('Invalid external Harness');
    return route;
  }
  const legacy = /^harnessmix\/(pi|claude-code|deepseek-harness|antigravity|omp|opencode|grok)-native(?:@(.+))?$/.exec(model);
  if (!legacy) return null;
  return legacy[2] === undefined ? { harnessId: legacy[1] } : decodeLegacySuffix(legacy[1], legacy[2]);
}

module.exports = {
  ALIASES,
  NATIVE_ROUTE_HARNESSES,
  HARNESS_PROTOCOL_MODES,
  HARNESS_INSTALL_COMMANDS,
  HARNESS_AUTH_INFO,
  externalId,
  internalId,
  protocolModeFor,
  modelRef,
  routeModel,
  decodeRoute,
};
