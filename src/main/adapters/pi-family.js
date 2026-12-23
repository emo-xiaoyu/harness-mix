const { execFile } = require("node:child_process");
const os = require("node:os");
const path = require('node:path');
const { JsonlProcess, cliSpawn } = require("../host/jsonl");
const { sessionUsage, latestUsage } = require('./pi-usage');
const { recordNative } = require('../harness-adapter/fixture-recorder');
const { createPiSubagentBridge } = require('./pi-subagents');

function toolText(content) {
  const text = Array.isArray(content) ? content.filter(b => b.type === 'text').map(b => b.text).join('\n') : String(content ?? '');
  return text.length > 24000 ? text.slice(0, 24000) + '\n[桌面预览已截断]' : text;
}

function firstLine(value) {
  if (value == null) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.split("\n").find((line) => line.trim())?.slice(0, 120) ?? "";
}

function summarizeContent(content) {
  if (!Array.isArray(content)) return firstLine(content);
  const text = content.find((block) => block.type === "text")?.text;
  return firstLine(text ?? "");
}

function sanitizeName(title) {
  return String(title || "").replace(/["&|<>^%]/g, "").trim().slice(0, 40) || "Harness Mix 任务";
}

// 文件编辑类工具的目标路径（结构化元数据）：Host 用它把全工作区快照收窄为
// 「本轮真实触碰的文件」，让并发同目录的会话各自只显示自己的改动。
const FILE_EDIT_TOOLS = new Set(["edit", "write", "multiedit", "multi_edit", "apply_patch"]);
function editTarget(event) {
  const tool = String(event.toolName || "").toLowerCase();
  const target = event.args && typeof event.args.path === "string" ? event.args.path : null;
  return FILE_EDIT_TOOLS.has(tool) && target ? { path: target } : {};
}

/** 工具结果里的图片块 → 统一 artifact 事件（各 Harness 返回产物在桌面层对齐呈现；超大图片不入会话存档） */
function imageArtifacts(content, toolCallId) {
  if (!Array.isArray(content)) return [];
  const out = [];
  content.forEach((block, i) => {
    if (block?.type !== "image" || typeof block.data !== "string" || !block.data) return;
    if (block.data.length > 5_000_000) return;
    out.push({ kind: "artifact", artifact: { id: `${toolCallId ?? "pi"}-img-${i}`, type: "image", name: block.name || "图片", mime: block.mimeType || "image/png", data: block.data } });
  });
  return out;
}

/** project() 可能返回数组（工具结果同时有摘要与图片产物），统一展开投影 */
function emitAll(emitEvent, mapped) {
  for (const item of Array.isArray(mapped) ? mapped : [mapped]) if (item) emitEvent(item);
}

/** Pi 家族工厂的权限模型按家族成员原生面注入；两者的启动旗标不同，不得共用目录。
 * Pi（pi-coding-agent）的权限模型 = 项目信任（project trust）：启动时用 --approve / --no-approve 覆盖一次。
 * 实测校准（本机 pi 0.84.2 `pi --help`）：--approve/-a「Trust project-local files for this run」、
 * --no-approve/-na「Ignore project-local files for this run」；default 即不传旗标（走 defaultProjectTrust 全局设置）。 */
const PI_PERMISSION_MODES = [
  { id: "default", label: "默认", description: "按全局设置处理项目级设置与扩展（defaultProjectTrust）" },
  { id: "approve", label: "信任项目", description: "本次信任该项目的设置与扩展（--approve）" },
  { id: "no-approve", label: "忽略项目资源", description: "本次不加载项目级设置与扩展（--no-approve）" },
];

/** OMP（Pi 的 fork）权限模型已与 Pi 分叉：启动旗标为 --approval-mode always-ask|write|yolo
 * （覆盖 tools.approvalMode，仅本次运行不持久化；--auto-approve/--yolo 是 yolo 捷径），
 * 无 --approve/--no-approve。实测本机 @oh-my-pi/pi-coding-agent 18.1.19：
 * src/cli/flag-tables.ts（--approval-mode 合法值）、src/cli/args.ts（--auto-approve/--yolo 解析）、
 * src/config/settings-schema.ts（三档语义，描述为上游原文的中文转写）。 */
const OMP_APPROVAL_MODES = [
  { id: "always-ask", label: "Always ask", description: "自动放行只读工具；写入与执行类工具需确认。" },
  { id: "write", label: "Write", description: "自动放行只读与写入工具；执行类工具（bash、浏览器、任务等）需确认。" },
  { id: "yolo", label: "Yolo", description: "自动放行全部层级工具；用户策略仍可要求确认或拦截。", dangerous: true },
];

/** Pi 的权限模式 → 启动旗标（default 不传旗标） */
function piPermissionLaunchArgs(mode) {
  if (mode === "approve") return ["--approve"];
  if (mode === "no-approve") return ["--no-approve"];
  return [];
}

/** OMP 的权限模式 → 启动旗标（--approval-mode 逐值下发，不持久化） */
function ompPermissionLaunchArgs(mode) {
  return OMP_APPROVAL_MODES.some((entry) => entry.id === mode) ? ["--approval-mode", mode] : [];
}

/**
 * Pi 家族 Adapter 工厂：Pi 与 Oh My Pi（OMP，Pi 的 fork）共用 --mode rpc 协议。
 * 会话/模型/工具/权限都由原生程序维护，这里只做事件投影。
 * @param {{ id: string, name: string, icon: string, bin: string, packageHint: string, aliases?: string[] }} options
 */
function piFamily({ id, name, icon, bin, packageHint, aliases, permissionModes = PI_PERMISSION_MODES, permissionLaunchArgs = piPermissionLaunchArgs, sessionLaunchArgs, forkLaunchArgs }) {
  const manifest = {
    id,
    name,
    icon,
    aliases: aliases ?? [id],
    capabilities: { collaborationTools: true, streaming: true, thinking: true, tools: true, approvals: true, questions: true, models: true, thinkingLevels: true, permissionModes: true, resume: true, fork: true, forkFromMessage: true, compaction: true, usage: true, contextUsage: true, attachments: true },
  };

  function forwardEvent(process, event, emit) {
    recordNative(manifest.id, event);
    if (process.piSubagentBridge?.onEvent(event)) return;
    if (event.type === 'message_update' && event.assistantMessageEvent?.type === 'text_delta' && event.assistantMessageEvent.delta) process.harnessMixAnswer = (process.harnessMixAnswer || '') + event.assistantMessageEvent.delta;
    if (event.type === 'message_end' && event.message?.role === 'assistant') {
      // 失败不在 message_end 定论：紧随其后的 agent_end 携带 willRetry，由它决定投影
      // 「自动重试中」还是最终错误。若在此直接发 error，Host 会提前把 Turn 结算为失败，
      // 自动重试成功的事件全被丢弃，用户重发消息还会撞上原生 "Agent is already processing"。
      const failed = event.message.stopReason === 'error' || event.message.errorMessage;
      if (!failed && !process.harnessMixAnswer) {
        const answer = Array.isArray(event.message.content) ? event.message.content.filter(block => block?.type === 'text').map(block => block.text || '').join('\n') : '';
        if (answer) emit({ kind: 'text-delta', text: answer });
      }
    }
    if (event.type !== 'agent_settled') { emitAll(emit, project(event)); return; }
    // Capture the native leaf before exposing completion; later forks use this boundary.
    void process.command({ type: 'get_entries' }).then(data => {
      emit({ ...project(event), nativeRef: { sessionId: event.sessionId, checkpointId: data.leafId } });
    }, () => emitAll(emit, project(event)));
  }

  function spawnProcess(args, cwd, hooks, collaboration) {
    if (collaboration) args.push('--extension', path.join(__dirname, '../host/collaboration-pi.mjs'));
    const { command, args: cliArgs } = cliSpawn(bin, ["--mode", "rpc", ...args]);
    return new JsonlProcess(command, cliArgs, { cwd, ...(collaboration ? { env: { ...process.env, ...collaboration.env } } : {}) }, hooks);
  }

  function create(emit) {
    return {
      manifest,

      async inspect() {
        const result = await new Promise((resolve) => {
          const { command, args } = cliSpawn(bin, ["--version"]);
          execFile(command, args, { windowsHide: true }, (error, stdout) => resolve({ ok: !error, stdout }));
        });
        return result.ok
          ? { available: true, detail: `${bin} ${String(result.stdout).trim()}` }
          : { available: false, detail: `未找到 ${bin} CLI（${packageHint}）` };
      },

      async open({ thread, emit: emitEvent, diagnostic, collaboration }) {
        const args = typeof sessionLaunchArgs === 'function'
          ? sessionLaunchArgs(thread)
          : (thread.restore && thread.nativeSessionFile
            ? ['--session', thread.nativeSessionFile]
            : ["--session-id", thread.nativeSessionId, "--name", sanitizeName(thread.title)]);
        // 权限模式只在该原生 CLI 真正支持的旗标集内映射（Pi 项目信任 vs OMP --approval-mode）
        args.push(...permissionLaunchArgs(thread.options?.permissionMode));
        const process = spawnProcess(args, thread.cwd, {
          onEvent: event => forwardEvent(process, event, emitEvent),
          onDiagnostic: (message) => diagnostic(message),
          onExit: (error) => {
            if (!process.closing) emitEvent({ kind: 'error', message: error?.message || `${name} 进程意外退出` });
          },
        }, collaboration);
        process.piSubagentBridge = createPiSubagentBridge(process, thread.nativeSessionId, emitEvent, name);
        try {
          const state = await process.command({ type: "get_state" });
          let model = state?.model ? { id: state.model.id, name: state.model.name, provider: state.model.provider } : undefined;
          // 应用草稿期选择的模型与思考档位（仍由原生程序执行切换）
          if (thread.options?.model) {
            if (!thread.options.model.provider) throw new Error(`${name} 模型选择缺少原生 provider`);
            const selected = await process.command({ type: "set_model", provider: thread.options.model.provider, modelId: thread.options.model.id });
            model = { id: selected?.id ?? thread.options.model.id, name: selected?.name ?? thread.options.model.name, provider: selected?.provider ?? thread.options.model.provider };
          }
          if (thread.options?.thinking) await process.command({ type: "set_thinking_level", level: thread.options.thinking });
          return {
            process,
            collaborationEnabled: !!collaboration,
            nativeSessionId: state?.sessionId ?? thread.nativeSessionId,
            nativeSessionFile: state?.sessionFile,
            model,
          };
        } catch (error) {
          process.closing = true;
          process.stop();
          throw error;
        }
      },

      async send(session, text, hooks, attachments) {
        if (typeof text === 'string' && text.trim() === '/compact') {
          return this.executeCommand(session, 'compact', hooks);
        }
        // 图片走 RPC 原生 images 字段（base64）；文本附件由 Host 内联进 text
        const images = (attachments?.images ?? []).map((a) => ({ type: 'image', data: a.data, mimeType: a.mime }));
        session.process.harnessMixAnswer = '';
        // Pi 的 prompt 命令在 preflight（扩展 input 钩子、压缩检查等）完成后才 ack；
        // 此期间 abort 没有活动 run 可停，会落空，消息在 ack 后照常开跑（僵尸运行）。
        // 用 in-flight 计数 + cancelRequested 标志：ack 之后补一发 abort 把刚启动的 run 真正停掉。
        session.promptInFlight = (session.promptInFlight || 0) + 1;
        try {
          try {
            await session.process.command({ type: "prompt", message: text, ...(images.length ? { images } : {}) });
          } catch (error) {
            // Host 与原生状态偶发分叉（取消竞态、原生运行未收尾）时，按原生协议提示把消息
            // 排队为 followUp（当前运行结束后处理），而不是把内部错误直接抛给用户。
            if (!/already processing/i.test(String(error?.message))) throw error;
            await session.process.command({ type: "prompt", message: text, streamingBehavior: "followUp", ...(images.length ? { images } : {}) });
          }
        } finally {
          session.promptInFlight -= 1;
          if (session.cancelRequested && !session.promptInFlight) {
            session.cancelRequested = false;
            void session.process.command({ type: "abort" }).catch(() => {});
          }
        }
      },

      async cancel(session) {
        // prompt 仍在 preflight（ack 未回）时，这发 abort 大概率落空：置标志，由 send() 在 ack 后补停
        if (session.promptInFlight) session.cancelRequested = true;
        await session.process.command({ type: "abort" });
      },

      async listCommands(session) {
        const data = session ? await session.process.command({ type: 'get_commands' }) : null;
        return [{ id: 'compact', label: '压缩上下文', description: `由 ${name} 原生总结并压缩当前会话`, action: 'execute' },
          ...(data?.commands ?? []).filter(c => c.name !== 'compact').map(c => ({ id: c.name, label: '/' + c.name, description: c.description, action: 'insert', text: '/' + c.name + ' ' }))];
      },
      async executeCommand(session, commandId, { emit }) {
        if (commandId !== 'compact') throw new Error(`未知 ${name} 指令`);
        const result = await session.process.command({ type: 'compact' });
        emit({
          kind: 'compaction',
          state: 'completed',
          outcome: result?.cancelled ? 'cancelled' : 'succeeded',
          tokensBefore: result?.tokensBefore,
          tokensAfter: result?.tokensAfter ?? result?.estimatedTokensAfter,
          summary: `上下文已由 ${name} 压缩。`,
        });
        emit({ kind: 'completed', finalAnswer: !result?.cancelled });
      },

      async listModels() {
        // 需要进程内目录，由 runtime 在 open 后调用 listModels(session)
        return null;
      },

      async listModelsFor(session) {
        const data = await session.process.command({ type: "get_available_models" });
        const models = Array.isArray(data?.models) ? data.models : [];
        return models.map((m) => ({ id: m.id, name: m.name || m.id, provider: m.provider }));
      },

      async setModel(session, model) {
        const data = await session.process.command({ type: "set_model", provider: model.provider, modelId: model.id });
        return data ? { id: data.id ?? model.id, name: data.name ?? model.name, provider: data.provider ?? model.provider } : model;
      },

      /** 审批/提问应答：extension_ui_response 子协议 */
      async respond(session, _requestId, response) {
        const payload = { type: "extension_ui_response", id: _requestId };
        if (response.cancelled) payload.cancelled = true;
        else if (response.confirmed !== undefined) payload.confirmed = response.confirmed;
        else payload.value = response.optionId ?? response.value ?? "";
        session.process.send(payload);
      },

      async setThinkingLevel(session, level) {
        await session.process.command({ type: "set_thinking_level", level });
      },

      /** 上下文窗口占用：原生统计（与压缩/页脚同源） */
      async getContextUsage(session) {
        const data = await session.process.command({ type: "get_session_stats" });
        return sessionUsage(data);
      },

      /** 目录探测：临时起一个无会话 RPC 进程，拿模型目录与思考档位后即销毁（带缓存由 runtime 负责） */
      async describe() {
        const process = spawnProcess(["--no-session"], os.tmpdir(), {});
        try {
          const modelsData = await process.command({ type: "get_available_models" });
          const levelsData = await process.command({ type: "get_available_thinking_levels" }).catch(() => null);
          return {
            models: (modelsData?.models ?? []).map((m) => ({ id: m.id, name: m.name || m.id, provider: m.provider, contextWindow: m.contextWindow })),
            thinkingLevels: (levelsData?.levels ?? []).map((l) => ({ id: l, label: l })),
            permissionModes,
          };
        } finally {
          process.stop();
        }
      },

      async describeFor(session) {
        const [models, levels] = await Promise.all([
          this.listModelsFor(session),
          session.process.command({ type: 'get_available_thinking_levels' }),
        ]);
        return { models, thinkingLevels: (levels?.levels ?? []).map(id => ({ id, label: id })), permissionModes };
      },

      /** 任务级 Fork：另起进程，用 CLI --fork 从源会话分叉出全新原生会话 */
      async fork(sourceThread, { emit: emitEvent, diagnostic, message }) {
        const args = typeof forkLaunchArgs === 'function'
          ? forkLaunchArgs(sourceThread)
          : ["--fork", sourceThread.nativeSessionId, "--name", `${sanitizeName(sourceThread.title)} · Fork`];
        const process = spawnProcess(args, sourceThread.cwd, {
          onEvent: event => forwardEvent(process, event, emitEvent),
          onDiagnostic: (message) => diagnostic(message),
          onExit: (error) => {
            if (!process.closing) emitEvent({ kind: 'error', message: error?.message || `${name} 进程意外退出` });
          },
        });
        try {
          if (message) {
            const data = await process.command({ type: 'get_entries' });
            const entries = new Map(data.entries.map(entry => [entry.id, entry]));
            const branch = [];
            for (let entry = entries.get(data.leafId); entry; entry = entries.get(entry.parentId)) branch.unshift(entry);
            let checkpoint = message.coreTurn?.nativeTurnRef?.checkpointId;
            if (!checkpoint) {
              const final = message.coreItems?.filter(item => item.phase === 'final').map(item => item.content).join('') || message.text;
              const matches = branch.filter(entry => entry.type === 'message' && entry.message.role === 'assistant'
                && entry.message.content?.filter(block => block.type === 'text').map(block => block.text).join('') === final);
              if (matches.length !== 1) throw new Error('这条旧回复缺少可唯一定位的原生记录，请从最新回复分支。');
              checkpoint = matches[0].id;
            }
            const index = branch.findIndex(entry => entry.id === checkpoint);
            if (index < 0) throw new Error('该回复不在当前原生会话分支中');
            const nextUser = branch.slice(index + 1).find(entry => entry.type === 'message' && entry.message.role === 'user');
            if (nextUser) {
              const result = await process.command({ type: 'fork', entryId: nextUser.id });
              if (result?.cancelled) throw new Error('原生 Harness 取消了分支操作');
            }
          }
          const state = await process.command({ type: 'get_state' });
          if (!state?.sessionId || state.sessionId === sourceThread.nativeSessionId) throw new Error(`${name} 未返回新的 Fork 会话`);
          process.piSubagentBridge = createPiSubagentBridge(process, state.sessionId, emitEvent, name);
          return { session: { process, nativeSessionId: state.sessionId, nativeSessionFile: state.sessionFile, model: state.model } };
        } catch (error) { process.closing = true; process.stop(); throw error; }
      },

      async close(session) {
        session.process.closing = true;
        session.process.piSubagentBridge?.close();
        session.process.stop();
      },
    };
  }

  /** 原生事件 → 统一事件投影（事件转换层） */
  function project(event) {
    const mapped = projectEvent(event);
    const nativeRef = {
      sessionId: event.sessionId,
      itemId: event.message?.id,
      toolCallId: event.toolCallId,
      ...(event.type === 'extension_ui_request' ? { interactionId: String(event.id) } : {}),
    };
    const enrich = value => value ? { ...value, nativeRef } : value;
    return Array.isArray(mapped) ? mapped.map(enrich) : enrich(mapped);
  }

  function projectEvent(event) {
    switch (event.type) {
      case 'message_end':
        return latestUsage(event.message);
      case "message_update": {
        const delta = event.assistantMessageEvent || {};
        if (delta.type === "text_delta" && delta.delta) return { kind: "text-delta", text: delta.delta };
        if (delta.type === "thinking_delta" && delta.delta) return { kind: "thinking-delta", text: delta.delta };
        return null;
      }
      case "tool_execution_start":
        return { kind: "tool", toolCallId: event.toolCallId, title: event.toolName || "工具", state: "running", detail: firstLine(event.args ? Object.values(event.args)[0] : ""), input: toolText(event.args?.command ?? JSON.stringify(event.args ?? {}, null, 2)), ...editTarget(event) };
      case "tool_execution_update":
        return { kind: "tool", toolCallId: event.toolCallId, title: event.toolName || "工具", state: "running", detail: summarizeContent(event.partialResult?.content), output: toolText(event.partialResult?.content), ...editTarget(event) };
      case "tool_execution_end":
        return [
          { kind: "tool", toolCallId: event.toolCallId, title: event.toolName || "工具", state: event.isError ? "error" : "done", detail: summarizeContent(event.result?.content), output: toolText(event.result?.content), ...editTarget(event) },
          ...imageArtifacts(event.result?.content, event.toolCallId),
        ];
      case "extension_ui_request": {
        if (event.method === "notify") return { kind: "notice", level: event.notifyType || "info", text: event.message || event.title || "通知" };
        if (event.method === "setStatus") return event.statusText ? { kind: "status", text: event.statusText } : null;
        if (["select", "confirm", "input", "editor"].includes(event.method)) {
          return {
            kind: "approval",
            requestId: event.id,
            method: event.method,
            title: event.title || "Harness 请求确认",
            message: event.message,
            placeholder: event.placeholder ?? event.prefill,
            options: Array.isArray(event.options) ? event.options.map((o) => ({ id: String(o), label: String(o) })) : undefined,
          };
        }
        return null;
      }
      case "agent_settled":
        return { kind: "completed", finalAnswer: true };
      case "agent_end":
        if (event.willRetry) return { kind: "status", text: "请求失败，自动重试中…" };
        {
          const message = event.message || event.messages?.findLast?.(row => row?.role === 'assistant');
          return message?.stopReason === 'error' || message?.errorMessage ? { kind: 'error', message: message.errorMessage || `${name} native model turn failed` } : null;
        }
      case "auto_retry_start":
        return { kind: "status", text: `自动重试（${event.attempt}/${event.maxAttempts}）…` };
      case "auto_retry_end":
        return event.success ? { kind: "status", text: "重试成功" } : { kind: "error", message: `自动重试失败：${event.finalError || "未知错误"}` };
      case "compaction_start":
        return { kind: "compaction", state: "running" };
      case "compaction_end":
        return [
          { kind: "status", text: `压缩完成（${event.result?.tokensBefore ?? ''} → ${event.result?.estimatedTokensAfter ?? ''} tokens）` },
          ...(event.result ? [{ kind: "compaction", state: "completed", outcome: "succeeded", tokensBefore: event.result.tokensBefore, tokensAfter: event.result.estimatedTokensAfter }] : []),
        ];
      case "extension_error":
        return { kind: "notice", level: "error", text: `扩展错误：${event.error}` };
      default:
        return null;
    }
  }

  // forwardEvent 暴露给回放/单测（runtime 经由 create().open() 闭包使用同一份实现）
  // permissionModes 暴露注入的本成员权限目录（测试/契约侧可校验，不必拉起原生进程）
  return { manifest, create, project, forwardEvent, permissionModes };
}

module.exports = { piFamily, PI_PERMISSION_MODES, OMP_APPROVAL_MODES, piPermissionLaunchArgs, ompPermissionLaunchArgs };
