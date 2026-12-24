import { describe, expect, it } from "vitest";
import { installTeamCards, parseTeamPayload } from "../src/renderer-team-cards.js";

describe("renderer-team-cards", () => {
  it("parses embedded Agent Team payloads with nested driver and lead metadata", () => {
    expect(parseTeamPayload("")).toBeNull();
    expect(parseTeamPayload("plain transcript text")).toBeNull();

    const payload = {
      action: "task_assigned",
      team_id: "team-1",
      name: "全栈缺陷评审组",
      goal: "定位并修复并发竞态",
      status: "active",
      lead_thread_id: "lead-1",
      lead: { id: "lead", name: "Team Lead", role: "协调与验收", agent: "codex", display_status: "working" },
      members: [
        { id: "m1", name: "缺陷审查员", role: "审查调用链", agent: "claude", display_status: "working" },
      ],
      tasks: [
        { id: "8bacaadb-fa22-4a1e-9999-000000000001", title: "扫描异步锁竞态", assignee: "m1", status: "in_progress" },
      ],
      messages: [
        { id: "msg-1", from: "lead", to: "m1", body: "请优先排查 store.js", at: 1700000000000 },
      ],
      driver: { script_id: "script-1", status: "running", phase: "review", tasks: [] },
    };

    const parsed = parseTeamPayload(`工具输出：\n${JSON.stringify(payload)}\n完成`);
    expect(parsed).not.toBeNull();
    expect(parsed?.team_id).toBe("team-1");
    expect(parsed?.name).toBe("全栈缺陷评审组");
    expect(parsed?.driver?.phase).toBe("review");
    expect(parsed?.members).toHaveLength(1);
    expect(parsed?.tasks).toHaveLength(1);
    expect(parsed?.messages).toHaveLength(1);
  });

  it("ignores JSON objects missing required team fields", () => {
    const partial = JSON.stringify({ team_id: "team-1", name: "incomplete", members: [] });
    expect(parseTeamPayload(partial)).toBeNull();
  });

  it("degrades safely when document is unavailable or minimal", () => {
    const control = installTeamCards();
    expect(typeof control.scan).toBe("function");
    expect(typeof control.dispose).toBe("function");
    control.scan();
    control.dispose();
  });
});
