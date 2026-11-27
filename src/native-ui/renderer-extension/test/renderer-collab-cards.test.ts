import { describe, expect, it } from "vitest";
import {
  parseCollabPayload,
  formatDiffHtml,
  installCollabCards,
} from "../src/renderer-collab-cards.js";

describe("renderer-collab-cards", () => {
  it("parses collaboration payloads correctly", () => {
    expect(parseCollabPayload("")).toBeNull();
    expect(parseCollabPayload("hello world")).toBeNull();

    const payload = {
      task_id: "task-123",
      child_thread_id: "thread-child-456",
      agent_type: "pi",
      status: "completed",
    };
    const text = `Agent 协作 · Pi\n${JSON.stringify(payload)}`;
    const parsed = parseCollabPayload(text);
    expect(parsed).not.toBeNull();
    expect(parsed?.task_id).toBe("task-123");
    expect(parsed?.child_thread_id).toBe("thread-child-456");
    expect(parsed?.agent_type).toBe("pi");
  });

  it("sanitizes untrusted payload fields", () => {
    // 转录内嵌 JSON 可被任意被模型读取的内容注入：非 string 字段一律丢弃、长度封顶
    const hostile = JSON.stringify({
      task_id: "t1",
      agent_type: { evil: "<img src=x onerror=alert(1)>" },
      status: 42,
      child_thread_id: "c1",
      workspace: { mode: "worktree", cwd: 123 },
      applied: "yes",
    });
    const parsed = parseCollabPayload(`前缀 ${hostile} 后缀`);
    expect(parsed?.agent_type).toBeUndefined();
    expect(parsed?.status).toBeUndefined();
    expect(parsed?.child_thread_id).toBe("c1");
    expect(parsed?.workspace?.mode).toBe("worktree");
    expect(parsed?.workspace?.cwd).toBeUndefined();
    expect(parsed?.applied).toBeUndefined();
  });

  it("extracts nested payloads via balanced braces", () => {
    const nested = JSON.stringify({
      task_id: "t2",
      child_thread_id: "c2",
      workspace: { mode: "worktree", branch: "codex/collab-x" },
    });
    const parsed = parseCollabPayload(`输出 ${nested} 完成`);
    expect(parsed?.workspace?.branch).toBe("codex/collab-x");
  });

  it("formats diff HTML with color coding", () => {
    expect(formatDiffHtml("")).toContain("暂无文件改动");

    const diff = `--- a/file.txt\n+++ b/file.txt\n@@ -1,3 +1,3 @@\n-old line\n+new line\n context`;
    const html = formatDiffHtml(diff);
    expect(html).toContain("+new line");
    expect(html).toContain("-old line");
    expect(html).toContain("#22c55e1a");
    expect(html).toContain("#ef44441a");
  });

  it("handles environment safely when document is not in global scope", () => {
    const control = installCollabCards();
    expect(typeof control.scan).toBe("function");
    expect(typeof control.dispose).toBe("function");
    control.scan();
    control.dispose();
  });
});
