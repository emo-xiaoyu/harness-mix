'use strict';

// Canonical ACP tool taxonomy and structured location/summary extraction.
// Harness-name agnostic: shared across EventNormalizer, adapters, and UI projections.

const CANONICAL_ACP_KINDS = new Set([
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'other',
]);

const BOUNDARY = '(?=$|[\\s._/-])';
const KIND_PATTERNS = [
  ['think', new RegExp(`(^|[\\s._/-])(think|plan|reason|todo|todo_write|todowrite|update_steps|update_focus)${BOUNDARY}`)],
  ['read', new RegExp(`(^|[\\s._/-])(read|view|cat|list_dir|ls|open_file|get_file|read_file|view_file)${BOUNDARY}`)],
  ['edit', new RegExp(`(^|[\\s._/-])(edit|write|replace|patch|create_file|write_file|write_to_file|edit_file|multi_replace|apply_patch|ast_edit|notebook)${BOUNDARY}`)],
  ['delete', new RegExp(`(^|[\\s._/-])(delete|remove|rm|unlink)${BOUNDARY}`)],
  ['move', new RegExp(`(^|[\\s._/-])(move|rename|mv)${BOUNDARY}`)],
  ['fetch', new RegExp(`(^|[\\s._/-])(fetch|web|web_search|search_web|http|url|browse|curl)${BOUNDARY}`)],
  ['search', new RegExp(`(^|[\\s._/-])(search|grep|glob|find|ripgrep|locate|query|lsp|ast_grep|find_by_name|grep_search)${BOUNDARY}`)],
  ['execute', new RegExp(`(^|[\\s._/-])(exec|execute|run_command|command|bash|shell|terminal|powershell|pwsh|cmd|sh|eval)${BOUNDARY}`)],
];

function normalizeAcpToolKind(rawKind, toolName) {
  const k = String(rawKind ?? '').trim().toLowerCase();
  if (CANONICAL_ACP_KINDS.has(k)) return k;
  const combined = `${k} ${String(toolName ?? '').trim().toLowerCase()}`;
  for (const [kind, re] of KIND_PATTERNS) {
    if (re.test(combined)) return kind;
  }
  return 'other';
}

function extractToolLocations(rawInput) {
  let obj = rawInput;
  if (typeof rawInput === 'string') {
    try { obj = JSON.parse(rawInput); } catch { return []; }
  }
  if (!obj || typeof obj !== 'object') return [];
  const filePath = obj.path ?? obj.file_path ?? obj.filePath ?? obj.TargetFile ?? obj.Path ?? obj.file;
  if (typeof filePath !== 'string' || !filePath.trim()) return [];
  const line = Number(obj.line ?? obj.start_line ?? obj.StartLine);
  return [{
    path: filePath.trim(),
    ...(Number.isInteger(line) && line > 0 ? { line } : {}),
  }];
}

function summarizeToolInput(rawInput, fallbackTitle = '') {
  if (rawInput == null) return fallbackTitle;
  let obj = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) return fallbackTitle;
    try { obj = JSON.parse(trimmed); } catch { return trimmed.split('\n')[0].slice(0, 140); }
  }
  if (!obj || typeof obj !== 'object') return String(obj).slice(0, 140);
  const preferred = obj.command ?? obj.CommandLine ?? obj.cmd ?? obj.path ?? obj.file_path ?? obj.Path ?? obj.TargetFile ?? obj.query ?? obj.Query ?? obj.pattern ?? obj.url ?? obj.description;
  if (typeof preferred === 'string' && preferred.trim()) {
    return preferred.trim().split('\n')[0].slice(0, 140);
  }
  return fallbackTitle;
}

module.exports = {
  CANONICAL_ACP_KINDS,
  normalizeAcpToolKind,
  extractToolLocations,
  summarizeToolInput,
};
