import type { JSX } from "preact";

interface IconEntry {
  label: string;
  svg: string;
}

interface IconsDictionary {
  models: Record<string, IconEntry>;
  harnesses: Record<string, IconEntry>;
}

interface ModelFamilyRule {
  id: string;
  pattern: string;
}

declare global {
  // Injected at bundle time by scripts/build-native.cjs from src/assets/icons/
  var __HARNESS_MIX_ICONS__: IconsDictionary | undefined;
  var __HARNESS_MIX_MODEL_FAMILIES__: ModelFamilyRule[] | undefined;
}

const HARNESS_ALIAS: Record<string, string> = {
  "claude-code": "claude",
  "deepseek-harness": "dsh",
  "codex-harness": "codex",
  workbuddy: "codebuddy",
  agy: "antigravity",
};

const BRAND_TINTS: Record<string, string> = {
  gemini: "#4e8dff",
  deepseek: "#4d6bfe",
  claude: "#d97757",
  zai: "#3b82f6",
  minimax: "#f43f5e",
  xiaomimimo: "#ff6900",
  pi: "#a78bfa",
  omp: "#f59e0b",
};

const dataUriCache = new Map<string, string>();

function toSvgDataUri(svg: string): string {
  const cached = dataUriCache.get(svg);
  if (cached) return cached;
  const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  dataUriCache.set(svg, encoded);
  return encoded;
}

export function resolveModelFamilyId(modelOrName?: string | null): string {
  const text = String(modelOrName ?? "").trim();
  if (!text) return "astra";
  const rules = globalThis.__HARNESS_MIX_MODEL_FAMILIES__ ?? [];
  for (const rule of rules) {
    try {
      if (new RegExp(rule.pattern, "i").test(text)) return rule.id;
    } catch {
      // ignore invalid pattern
    }
  }
  if (/gemini/i.test(text)) return "gemini";
  if (/deepseek/i.test(text)) return "deepseek";
  if (/claude|anthropic|sonnet|opus|haiku/i.test(text)) return "claude";
  if (/doubao|volcengine|seed|豆包/i.test(text)) return "doubao";
  if (/mistral|codestral|devstral|mixtral/i.test(text)) return "mistral";
  if (/llama|meta-/i.test(text)) return "meta";
  if (/cohere|command-r/i.test(text)) return "cohere";
  if (/gpt|openai|\bo[134](?:-|\b)/i.test(text)) return "openai";
  if (/qwen|qwq/i.test(text)) return "qwen";
  if (/kimi|moonshot/i.test(text)) return "kimi";
  if (/glm|zhipu|z[.-]?ai/i.test(text)) return "zai";
  if (/grok|x[.-]?ai/i.test(text)) return "grok";
  if (/minimax/i.test(text)) return "minimax";
  if (/hunyuan/i.test(text)) return "hunyuan";
  if (/mimo|xiaomi/i.test(text)) return "xiaomimimo";
  return "astra";
}

export interface BrandIconProps {
  group: "harnesses" | "models";
  id: string;
  size?: number;
  boxed?: boolean;
  title?: string;
}

/**
 * Unified brand logo renderer preserving every Agent logo and Model family logo
 * from src/assets/icons/. SVGs with internal `<defs>`/`id=` are isolated via
 * `<img>` data URIs to avoid DOM ID collisions; `currentColor` SVGs render
 * inline so they adapt seamlessly to Codex light/dark themes.
 */
export function BrandIcon({ group, id, size = 16, boxed = false, title }: BrandIconProps): JSX.Element {
  const dict = globalThis.__HARNESS_MIX_ICONS__;
  const normalized = group === "harnesses"
    ? (HARNESS_ALIAS[id.toLowerCase()] ?? id.toLowerCase())
    : (dict?.models?.[id] ? id : resolveModelFamilyId(id));

  const entry = group === "harnesses"
    ? (dict?.harnesses?.[normalized] ?? dict?.harnesses?.[id] ?? dict?.harnesses?.codex)
    : (dict?.models?.[normalized] ?? dict?.models?.astra);

  const svg = entry?.svg ?? "";
  const label = title ?? entry?.label ?? id;
  const hasInternalIds = /\bid\s*=/i.test(svg);
  const tint = BRAND_TINTS[normalized];

  const glyph = svg
    ? (hasInternalIds
      ? (
        <span class="hm-brand-glyph" style={{ width: `${size}px`, height: `${size}px` }} title={label}>
          <img src={toSvgDataUri(svg)} alt={label} width={size} height={size} />
        </span>
      )
      : (
        <span
          class="hm-brand-glyph"
          style={{ width: `${size}px`, height: `${size}px`, ...(tint ? { color: tint } : {}) }}
          title={label}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ))
    : (
      <span
        class="hm-brand-glyph hm-mono"
        style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.max(10, size - 4)}px`, fontWeight: 700 }}
        title={label}
      >
        {label.slice(0, 1).toUpperCase()}
      </span>
    );

  if (!boxed) return glyph;
  const box = size + 10;
  return (
    <span class="hm-brand-badge" style={{ width: `${box}px`, height: `${box}px` }} title={label}>
      {glyph}
    </span>
  );
}
