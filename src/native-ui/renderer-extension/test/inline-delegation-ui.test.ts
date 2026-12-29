import { describe, expect, it, afterEach } from "vitest";
import type { VNode } from "preact";
import { BrandIcon, resolveModelFamilyId } from "../src/ui/BrandIcon.js";
import { InlineDelegationGroup } from "../src/ui/delegation/InlineDelegationGroup.js";
import { DelegationHubOrb } from "../src/ui/delegation/DelegationHubOrb.js";
import type { DelegationBatch } from "../src/ui/delegation/types.js";
import { createAgentGroupPreferenceStore } from "../src/agent-group-preference.js";

function collectVNodes(node: unknown, out: VNode[] = []): VNode[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) collectVNodes(child, out);
    return out;
  }
  const vn = node as VNode<Record<string, unknown>>;
  if ("type" in vn && "props" in vn) {
    out.push(vn);
    if (typeof vn.type === "function") {
      // Expand stateless functional components without hooks
      try {
        const rendered = (vn.type as (props: Record<string, unknown>) => unknown)(vn.props ?? {});
        collectVNodes(rendered, out);
      } catch {
        // Hookful component — inspected by element boundary
      }
    } else if (vn.props?.children !== undefined) {
      collectVNodes(vn.props.children, out);
    }
  }
  return out;
}

function collectText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  const vn = node as VNode<Record<string, unknown>>;
  if ("type" in vn && "props" in vn) {
    if (typeof vn.type === "function") {
      try {
        return collectText((vn.type as (props: Record<string, unknown>) => unknown)(vn.props ?? {}));
      } catch {
        return "";
      }
    }
    return collectText(vn.props?.children);
  }
  return "";
}

describe("BrandIcon, InlineDelegationGroup & primary harness defaults", () => {
  const originalIcons = globalThis.__HARNESS_MIX_ICONS__;

  afterEach(() => {
    globalThis.__HARNESS_MIX_ICONS__ = originalIcons;
  });

  it("resolves all 12 model families accurately", () => {
    expect(resolveModelFamilyId("gemini-4-neon")).toBe("gemini");
    expect(resolveModelFamilyId("claude-opus-4.5")).toBe("claude");
    expect(resolveModelFamilyId("deepseek-v4-pro")).toBe("deepseek");
    expect(resolveModelFamilyId("gpt-5.4-codex")).toBe("openai");
    expect(resolveModelFamilyId("qwen3-coder-max")).toBe("qwen");
    expect(resolveModelFamilyId("kimi-k2-thinking")).toBe("kimi");
    expect(resolveModelFamilyId("glm-5-coder")).toBe("zai");
    expect(resolveModelFamilyId("grok-4-code")).toBe("grok");
    expect(resolveModelFamilyId("minimax-m2")).toBe("minimax");
    expect(resolveModelFamilyId("hunyuan-t1")).toBe("hunyuan");
    expect(resolveModelFamilyId("xiaomi-mimo-pro")).toBe("xiaomimimo");
    expect(resolveModelFamilyId("custom-unknown")).toBe("astra");
  });

  it("isolates SVGs with internal id= via data-URI <img> while rendering currentColor SVGs inline", () => {
    globalThis.__HARNESS_MIX_ICONS__ = {
      harnesses: {
        antigravity: {
          label: "Antigravity",
          svg: '<svg viewBox="0 0 24 24"><defs><linearGradient id="ag-g1"></linearGradient></defs><path fill="url(#ag-g1)" d="M0 0h24v24H0z"/></svg>',
        },
        claude: {
          label: "Claude Code",
          svg: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 2h20v20H2z"/></svg>',
        },
      },
      models: {
        gemini: { label: "Gemini", svg: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M1 1h22v22H1z"/></svg>' },
      },
    };

    const agNodes = collectVNodes(BrandIcon({ group: "harnesses", id: "antigravity", size: 18, boxed: true }));
    const img = agNodes.find(n => n.type === "img");
    expect(img).toBeDefined();
    expect(String(img?.props?.src)).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);

    const claudeNodes = collectVNodes(BrandIcon({ group: "harnesses", id: "claude-code", size: 16 }));
    expect(claudeNodes.find(n => n.type === "img")).toBeUndefined();
    const inlineSpan = claudeNodes.find(n => n.type === "span" && Boolean((n.props as Record<string, unknown>)?.dangerouslySetInnerHTML));
    expect(inlineSpan).toBeDefined();
    expect((inlineSpan?.props?.style as Record<string, string>)?.color).toBe("#d97757");
  });

  it("renders InlineDelegationGroup with Hub Orb, Precision Fiber SVG, staged cards and fan-in relay", () => {
    const batch: DelegationBatch = {
      batchId: "batch-1",
      owner: "thread-lead",
      mode: "dag",
      selectionSource: "explicit",
      rationale: "并行调研后由主引擎汇聚验证",
      summary: "代码架构重构与安全审计",
      status: "running",
      stageCount: 2,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      runs: [
        {
          runId: "r1",
          stepNumber: 1,
          stageIndex: 0,
          dependsOnStepNumbers: [],
          agentId: "claude",
          roleLabel: "Claude Code",
          prompt: "检查认证边界与安全问题",
          capability: "readOnly",
          status: "completed",
          modelLabel: "claude-opus-4.5",
          durationMs: 4200,
          result: "未发现越权访问路径",
        },
        {
          runId: "r2",
          stepNumber: 2,
          stageIndex: 0,
          dependsOnStepNumbers: [],
          agentId: "antigravity",
          roleLabel: "Antigravity",
          prompt: "扫描前端组件与样式隔离",
          capability: "readOnly",
          status: "running",
          modelLabel: "gemini-4-neon",
          durationMs: 1800,
        },
        {
          runId: "r3",
          stepNumber: 3,
          stageIndex: 1,
          dependsOnStepNumbers: [1, 2],
          agentId: "dsh",
          roleLabel: "DeepSeek Harness",
          prompt: "综合两份报告输出落地补丁",
          capability: "workspaceWrite",
          status: "queued",
          modelLabel: "deepseek-v4",
          durationMs: 0,
        },
      ],
    };

    const tree = InlineDelegationGroup({ batch, selectedRunId: "r2", onOpenDetail: () => undefined });
    const nodes = collectVNodes(tree);
    const text = collectText(tree);

    expect(nodes.some(n => n.type === DelegationHubOrb)).toBe(true);
    expect(nodes.some(n => n.type === "svg" && n.props?.class === "hm-del-fiber-svg")).toBe(true);
    expect(nodes.filter(n => n.props?.class === "hm-del-card")).toHaveLength(3);
    expect(nodes.some(n => n.props?.class === "hm-del-card" && n.props?.["data-selected"] === "true")).toBe(true);
    expect(text).toContain("内联委派");
    expect(text).toContain("分阶段汇聚 · DAG");
    expect(text).toContain("并行汇聚移交（Fan-In）");
    expect(text).toContain("Claude Code");
    expect(text).toContain("Antigravity");
    expect(text).toContain("DeepSeek Harness");
  });

  it("places only the 5 external primary harnesses in main and tucks compat harnesses into more by default", () => {
    const store = createAgentGroupPreferenceStore(null);
    for (const primary of ["antigravity", "claude-code", "deepseek-harness", "pi", "omp"] as const) {
      expect(store.sectionOf(primary)).toBe("main");
    }
    for (const compat of ["opencode", "grok", "openclaw", "hermes", "qoder", "codebuddy", "zcode", "trae", "kiro-cli", "cursor-cli", "cline", "kimi-code"] as const) {
      expect(store.sectionOf(compat)).toBe("more");
    }
  });
});
