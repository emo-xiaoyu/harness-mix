<div align="center">

<p><a href="#zh">中文</a> · <a href="#en">English</a></p>

<img src="src/assets/brand-harness-mix.png" width="88" alt="Harness Mix logo">

# Harness Mix

**把所有主流原生 Coding Harness 接入官方 Codex Desktop 界面——官方 Codex 保持直通，跨 Agent 无缝接力、内联多拓扑委派与团队协同编排。**

<p>
  <a href="https://www.npmjs.com/package/@harness-mix/cli"><img alt="npm version" src="https://img.shields.io/npm/v/@harness-mix/cli?color=10a37f&label=npm"></a>
  <a href="https://github.com/emo-xiaoyu/harness-mix/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/emo-xiaoyu/harness-mix/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/emo-xiaoyu/harness-mix/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/emo-xiaoyu/harness-mix?color=2563eb&label=release"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0 OR MIT" src="https://img.shields.io/badge/license-Apache--2.0%20OR%20MIT-blue.svg"></a>
</p>

<p>
  <img alt="UI" src="https://img.shields.io/badge/UI-Codex%20Desktop-18181b.svg">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-x64%20%7C%20arm64-0078D4.svg">
  <img alt="macOS" src="https://img.shields.io/badge/macOS-arm64%20%7C%20x64-555555.svg">
  <img alt="Linux" src="https://img.shields.io/badge/Linux-Source%20Build-FCC624.svg">
  <a href="https://linux.do/"><img alt="Linux DO" src="https://img.shields.io/badge/Linux%20DO-%E7%A4%BE%E5%8C%BA-0A66C2.svg"></a>
</p>

<p>
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-核心亮点">核心亮点</a> ·
  <a href="#-界面与皮肤预览">界面预览</a> ·
  <a href="#-harness-支持矩阵">能力矩阵</a> ·
  <a href="https://github.com/emo-xiaoyu/harness-mix/releases">下载安装包</a>
</p>

</div>

---

<a id="zh"></a>

> [!IMPORTANT]
> **官方 Codex 受保护直通红线**：默认官方 Codex 账号与会话始终由 Codex Desktop 直接连接官方 `app-server`，不经过 Harness Mix Host、Shim 或 Protocol Core。Harness Mix **从不读取、保存或代理你的账号凭据**——模型调用、工具执行、原生会话与权限审批完全归各原生 Harness 自治。

## 🏛️ 架构概览

```mermaid
flowchart LR
  UI["Codex Desktop 原生界面\n(Codex Refined 扩展 + 内联委派抽屉)"]
  UI -->|"默认官方 Codex\n(受保护直通路由)"| Stock["官方 Codex App-Server"]
  UI -->|"显式选择的 Harness / 委派 / 团队"| Host["Harness Mix 本地内核\n(Host Runtime · Protocol Core · Delegation Engine)"]
  Host --> P["6 大主力维护 Harness\nCodex · Claude · Antigravity · DeepSeek · Pi · OMP"]
  Host --> C["12 个兼容基线 Harness\nOpenCode · Grok · OpenClaw · Hermes · CodeBuddy · ..."]
  Host --> A["自定义 ACP 注册表\n任意符合 ACP 协议的本地 Agent"]
```

## ✨ 主力支持与生态矩阵

**主力持续维护（6 个）** —— 默认展示在输入框主选择区，持续跟进上游版本升级与新特性适配：

<table align="center">
  <tbody>
    <tr>
      <td align="center" width="120"><img src="src/assets/icons/codex-harness.svg" width="32" height="32" alt="Codex"><br><b>Codex</b><br><sub>官方直通 + 协作</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/claude-color.svg" width="32" height="32" alt="Claude Code"><br><b>Claude Code</b><br><sub>Agent SDK</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/antigravity-color.svg" width="32" height="32" alt="Antigravity"><br><b>Antigravity</b><br><sub>agy CLI</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/deepseek-color.svg" width="32" height="32" alt="DeepSeek Harness"><br><b>DeepSeek</b><br><sub>Web / ACP</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/pi.svg" width="32" height="32" alt="Pi"><br><b>Pi</b><br><sub>RPC Mode</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/omp-color.svg" width="32" height="32" alt="Oh My Pi"><br><b>Oh My Pi</b><br><sub>RPC Mode</sub></td>
    </tr>
  </tbody>
</table>

<details>
<summary><b>展开查看 12 个兼容保留 Harness（版本冻结基线）+ 自定义 ACP 无限扩展</b></summary>

<br>

<table align="center">
  <tbody>
    <tr>
      <td align="center" width="110"><img src="src/assets/icons/opencode-color.svg" width="26" height="26" alt="OpenCode"><br><sub>OpenCode</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/grok-color.svg" width="26" height="26" alt="Grok"><br><sub>Grok</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/openclaw-color.svg" width="26" height="26" alt="OpenClaw"><br><sub>OpenClaw</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/hermes-color.svg" width="26" height="26" alt="Hermes"><br><sub>Hermes</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/codebuddy-color.svg" width="26" height="26" alt="CodeBuddy"><br><sub>CodeBuddy</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/kiro-cli-color.svg" width="26" height="26" alt="Kiro CLI"><br><sub>Kiro CLI</sub></td>
    </tr>
    <tr>
      <td align="center" width="110"><img src="src/assets/icons/cursor.svg" width="26" height="26" alt="Cursor CLI"><br><sub>Cursor CLI</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/qoder-color.svg" width="26" height="26" alt="Qoder"><br><sub>Qoder</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/zcode-color.svg" width="26" height="26" alt="ZCode"><br><sub>ZCode</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/trae-color.svg" width="26" height="26" alt="Trae"><br><sub>Trae</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/cline-color.svg" width="26" height="26" alt="Cline"><br><sub>Cline</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/kimi-code-moonshot.svg" width="26" height="26" alt="Kimi Code"><br><sub>Kimi Code</sub></td>
    </tr>
  </tbody>
</table>

> 🔌 **自定义 ACP 接入**：在 **设置 → 连接** 中可直接添加任意兼容 ACP 协议的自定义 Agent（内置 Claude Code ACP、Codex ACP、OpenCode ACP、Goose ACP 快捷预设），支持一键握手探测与本地持久化。

</details>

<p align="center"><sub>只有本机已安装且握手成功的 Harness 才会进入真实运行；图标与能力位全部严格来自适配器 <code>manifest</code> 声明。</sub></p>

## 🚀 快速开始

### 方式一：npm 全局安装（推荐）

```powershell
npm install --global @harness-mix/cli
harness-mix
```

升级到最新版本：

```powershell
npm update --global @harness-mix/cli
```

### 方式二：双击图形安装包（免 Node.js 环境）

前往 [GitHub Releases](https://github.com/emo-xiaoyu/harness-mix/releases) 下载对应平台安装器（Windows `x64/arm64` `.exe`、macOS `arm64/x64` `.dmg`）。安装器内置私有 Node 运行时与预编译 Rust 二进制，直接覆盖安装即可升级；详见 [安装包说明](docs/installers.md)。

> macOS / Linux 源码构建、平台前提与支持边界详见 [跨平台指南](docs/cross-platform.md)。首次运行会自动重启已打开的 Codex Desktop。

## 🌟 核心亮点

### 1. ⚡ 单次调用多拓扑内联委派 & 执行详情抽屉
- **多拓扑编排引擎 (`delegate_agents`)**：支持 **Parallel（并行扇出）**、**Sequential（串行流水线）**、**DAG（`depends_on` 依赖图）** 与 **Review Loop（循环审查验证）**，自动完成依赖拓扑校验、输出模板注入与工作树隔离。
- **内联委派流与详情抽屉**：在 Codex 消息流内直接渲染紧凑的 Preact Shadow DOM 委派流卡片与悬浮 Hub Orb；点击任意子代理行即滑出**右侧执行详情抽屉**，实时查看各 Agent 的工具调用时间线、流式输出、耗时，并支持直接追问（Follow-up）。

### 2. 🎨 Codex Refined 视觉体系 & LobeHub 全彩图标
- **克制原生质感**：主窗口采用与 Codex Desktop 一脉相承的中性单色体系（自动适配浅色 / 深色模式），设置中心、命令菜单与选择器采用 Raycast 悬浮层级。
- **全彩品牌与模型图标**：集成官方 LobeHub + Phasor 矢量图标，覆盖侧边栏会话列表、输入框模型胶囊、Agent 选择器、`#` 提及弹窗及设置中心；全面适配 Codex Desktop `26.1218` 布局。
- **30+ 内置皮肤市场**：内置 HeiGe（Miku / 原神 / 恋与深空 / 鸣潮 / 龙珠）、Codex Styler、Dream Skin、复古 QQ 千禧蓝及 12 套经典编辑器配色主题，带暗色可读性保护且对交互零侵入。

### 3. 🔌 ACP-First 适配架构 & 自定义 ACP 注册表
- **统一 ACP 工具分类学**：将所有 Harness 的工具事件归一化为标准分类（`read` / `edit` / `delete` / `move` / `search` / `execute` / `think` / `fetch`），精准提取文件路径、行号与执行摘要。
- **自定义 ACP 面板**：在 **设置 → 连接** 中声明式添加、测试并管理任意本地 ACP Agent，无需改写内核代码。

### 4. 🔄 跨 Harness 任务接力 & Agent Team 协同工作台
- **4 种平滑接力模式**（继续执行 / 执行上一方案 / 独立审查 / 重新分析）：保留对话历史、未提交改动与 Review 记录，脱敏检查点可随时暂停和恢复，切回原 Harness 时直接复用其原生 Session。
- **可操作 Agent Team 工作台**：最多 6 个并发具名 Harness 成员共享持久化任务依赖图与成员邮箱；支持任务取消/重试/改派、成员追问、中断收尾握手与一键续跑。通过受管技能 `agentteam` 与 `collaboration-cli.cjs`，**任意能执行 shell 命令的 Harness 都可担任团队长**（见 [CLI 协作前端设计](docs/cli-collaboration-design.md)）。

### 5. 🧩 全链路原生能力生态

| 能力模块 | 核心特性 | 入口与说明 |
| :--- | :--- | :--- |
| **🔍 原生子代理面板** | 16/18 个 Harness 回合内派生的原生子代理以原生卡片实时投影到 Codex 内容流 | 协议直读 + 会话文件扫描双通道，只读投影 |
| **📚 历史会话导入与 `#` 引用** | 一键导入 Pi / Claude / Codex / CodeBuddy 原生历史；`#` 菜单支持 Agents / 会话 / 团队三页签 | 脱敏按需翻页，提供 `get_session_info` / `list_session_messages` |
| **🧩 原生 Skills 与 MCP 管理** | 自动预建 18 个 Harness 原生 Skills 根目录，支持 `SKILL.md` / 文件夹拖拽安装与远程 HTTP/SSE MCP | 设置 → Skills / MCP；支持全局与项目作用域切换 |
| **📋 原生消息队列与验证门禁** | 完整接入 Codex Composer 排队、插队与自动排空；任务级 `/gate`、`/verify` 校验门禁 | `off` / `advisory` / `required` 三档保护分支合并 |
| **📊 用量 / 健康 / 存储治理** | 90 天增量用量聚合、全 Harness 握手体检与崩溃日志、Schema v3 分片惰性加载与防崩墓碑 | 设置 → 用量 / 健康 / 存储；纯本地，不触碰凭据 |
| **🩹 失败分类与多账户隔离** | 结构化归类连接 / 登录 / 额度 / 被拒 / 服务异常五类错误；Codex 多账户隔离与即时切换 | 设置 → 账号；提供按真实能力展示的重试 / 登录动作 |
| **🌐 ChatGPT 侧边栏桥接** | 一键脱敏提取当前会话上下文生成结构化草稿，直通注入 ChatGPT 快捷面板 | 跨工具讨论与复核无缝衔接 |

## 🖼️ 界面与皮肤预览

<p align="center">
  <img src="docs/images/codex-desktop-home.png" width="940" alt="Codex Desktop 原生首页中的 Harness Mix">
</p>

<details open>
<summary><b>Agent Team 团队工作台 & 原生子代理面板</b></summary>

<br>

<p align="center">
  <img src="docs/images/agent-team-workbench.png" width="940" alt="Codex 内容流内的 Agent Team 团队工作台">
</p>

<p align="center">
  <img src="docs/images/native-subagent-panel.png" width="940" alt="Codex 内容流中的原生子代理卡片面板">
</p>

</details>

<details>
<summary><b>🎨 皮肤市场精选预览（内置 30+ 主题，一键切换与恢复原生外观）</b></summary>

<br>

<table align="center">
  <tr>
    <td align="center"><img src="src/assets/skins/heige/themes/miku-488137/hero.webp" width="380" alt="Miku 主题"><br><sub>🎀 Miku</sub></td>
    <td align="center"><img src="src/assets/skins/heige/themes/genshin-night/hero.webp" width="380" alt="Genshin Night 主题"><br><sub>🌌 Genshin Night</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="src/assets/skins/heige/themes/deepspace-star/hero.webp" width="380" alt="Deepspace Star 主题"><br><sub>🌠 Deepspace Star</sub></td>
    <td align="center"><img src="src/assets/skins/heige/themes/wuthering-tide/hero.webp" width="380" alt="Wuthering Tide 主题"><br><sub>🌊 Wuthering Tide</sub></td>
  </tr>
</table>

</details>

## 📋 Harness 支持矩阵

> 💡 所有能力位均在各 Adapter `manifest` 中诚实声明，UI 按真实能力动态渲染，绝不靠名称猜测。详见 [原生 ACP 深度适配](docs/native-acp.md) 与 [Harness 管理说明](docs/harness-management.md)。

| Harness | 维护层级 | 原生接入协议 | 流式 | 思考 | 审批 | 提问 | 恢复 / Fork | 图片 | Skills | MCP | 原生子代理 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Codex** | 🟢 主力 | `codex app-server --stdio` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Claude Code** | 🟢 主力 | `@anthropic-ai/claude-agent-sdk` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Antigravity** | 🟢 主力 | `agy` CLI (`stream-json` / Hook) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **DeepSeek** | 🟢 主力 | Web Remote / 协作 ACP | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Pi** | 🟢 主力 | `pi --mode rpc` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ➖ | ✅ |
| **Oh My Pi** | 🟢 主力 | `omp --mode rpc` (`pi-family.js`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ➖ | ✅ |
| **OpenCode** | ⚪ 兼容 | `opencode serve` (HTTP / SSE) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Grok** | ⚪ 兼容 | `grok agent stdio` (`_x.ai/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **OpenClaw** | ⚪ 兼容 | Gateway WebSocket Loopback | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Hermes** | ⚪ 兼容 | `hermes acp` | ✅ | ✅ | ✅ | ➖ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **CodeBuddy** | ⚪ 兼容 | `codebuddy --acp` (`_codebuddy.ai/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Kiro CLI** | ⚪ 兼容 | `kiro-cli acp` (`_kiro/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ➖ | ✅ | ✅ | ➖ |
| **Cursor CLI** | ⚪ 兼容 | `cursor-agent acp` (`cursor/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ➖ | ✅ | ✅ | ✅ |
| **Qoder** | ⚪ 兼容 | `qoder --acp` | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **ZCode** | ⚪ 兼容 | `zcode.cjs app-server --stdio` | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ✅ | ✅ | ➖ | ✅ |
| **Trae** | ⚪ 兼容 | 兼容 ACP 桥接程序 | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ➖ | ✅ | ✅ | ➖ |
| **Cline** | ⚪ 兼容 | `cline --acp` | ✅ | ✅ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Kimi Code** | ⚪ 兼容 | `kimi acp` | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 / ➖ | 🟡 | ✅ | 🟡 | 🟡 |

<sub>注：✅ 原生支持并已验证；🟡 已按 Kimi ACP 协议适配，待本机账号登录实测；➖ 上游协议未开放或未声明。ZCode 原生子代理需较新版本（旧版自动降级不影响回合）。</sub>

<details>
<summary><b>展开查看进阶协议能力矩阵（计划模式 / 原生实时 Diff / 压缩 / 用量 / 模型与权限档 / 消息级 Fork）</b></summary>

<br>

| Harness | 计划模式 | 原生实时 Diff | 上下文压缩 | 用量上报 | 上下文余量 | 模型目录 | 思考档 | 权限档 | 消息级 Fork |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Codex** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Claude Code** | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Antigravity** | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **DeepSeek** | ✅ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ➖ | ✅ |
| **Pi** | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Oh My Pi** | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **OpenCode** | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Grok** | ➖ | ➖ | ✅ | ✅ | ➖ | ✅ | ✅ | ➖ | ➖ |
| **OpenClaw** | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ➖ | ➖ |
| **Hermes** | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ➖ | ➖ | ➖ |
| **CodeBuddy** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ➖ |
| **Kiro CLI** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ➖ | ➖ |
| **Cursor CLI** | ✅ | ✅ | ➖ | ➖ | ➖ | ✅ | ➖ | ✅ | ➖ |
| **Qoder** | ✅ | ✅ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ | ➖ |
| **ZCode** | ✅ | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ➖ |
| **Trae** | ✅ | ✅ | ➖ | ✅ | ✅ | ✅ | ➖ | ✅ | ➖ |
| **Cline** | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ➖ | ✅ | ➖ |
| **Kimi Code** | 🟡 | 🟡 | 🟡 | ➖ | ➖ | 🟡 | 🟡 | 🟡 | ➖ |

<sub>注：未声明原生实时 Diff 的 Harness 仍由 Host 统一提供最终快照 Diff；Claude Code 的计划档包含在其原生权限档目录（`plan`）中；DeepSeek 在协作 ACP 形态下降级不提供 Fork、压缩与权限档。</sub>

</details>

## 💻 源码运行与本地开发

开发环境需要近期 Node.js LTS（`22.19+` 或 `24.x`）与 npm；原生构建（`npm run build:native`）另需 Rust 工具链。

```powershell
git clone https://github.com/emo-xiaoyu/harness-mix.git
cd harness-mix
npm install
npm start
```

<details>
<summary><b>各原生 Harness 本地前提与环境变量覆盖</b></summary>

- **Codex**：安装 `@openai/codex`，确保 `codex` 命令可用。
- **Claude Code**：依赖内置 `@anthropic-ai/claude-agent-sdk`，认证由 Claude Code 原生环境管理。
- **Antigravity**：安装 Antigravity 桌面版并登录；内核自动探测其自带 `agy` CLI（Windows 默认 `%LOCALAPPDATA%\agy\bin\agy.exe`）。
- **DeepSeek Harness**：使用项目锁定的 `@deepseek-ai/dsh@0.2.2-rc.5`，可通过 `HARNESS_MIX_DSH_ROOT` 指定源码目录。
- **Pi / Oh My Pi**：确保本机 `pi` / `omp` 命令可用。
- **OpenCode / Grok / OpenClaw / Hermes / CodeBuddy / Kiro CLI / Cursor CLI / Qoder / Cline / Kimi Code / ZCode / Trae**：分别安装并登录对应官方 CLI；支持通过 `HARNESS_MIX_GROK_EXECUTABLE`、`HARNESS_MIX_HERMES_EXECUTABLE`、`HARNESS_MIX_KIMI_EXECUTABLE`、`HARNESS_MIX_ZCODE_EXECUTABLE`、`HARNESS_MIX_TRAE_EXECUTABLE` 覆盖路径。更多说明见 [原生 Codex 接入](docs/native-codex.md)。

</details>

### 验证与测试

```powershell
npm run check
npm run typecheck:native-ui
npm run test:native-ui
npm run test:core-all
npm run e2e:native
npm run smoke:native-ui
```

涉及真实 Harness 链路时可运行：

```powershell
npm run e2e:pi
npm run e2e:dsh
npm run e2e:claude
npm run e2e:codex
```

## 📄 License

Harness Mix 基于 [Apache License 2.0](LICENSE) 或 [MIT](LICENSE-MIT) 双许可证发布，可任选其一；第三方组件许可与归属信息见 [NOTICE](NOTICE)。

---

<a id="en"></a>

<div align="center">

# Harness Mix

**Plug every major native coding Harness into the official Codex Desktop UI — with a protected direct route for official Codex, seamless cross-agent handoff, inline multi-topology delegation, and Agent Teams.**

<p>
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-highlights">Highlights</a> ·
  <a href="#-ui--skin-previews">Previews</a> ·
  <a href="#-harness-support-matrix">Support Matrix</a> ·
  <a href="https://github.com/emo-xiaoyu/harness-mix/releases">Releases</a>
</p>

</div>

> [!IMPORTANT]
> **Official Codex Protected Direct Route**: Default official Codex accounts and threads always connect directly from Codex Desktop to the stock `app-server` — never routed through Harness Mix Host, Shim, or Protocol Core. Harness Mix **never reads, stores, or proxies your credentials**: models, tools, native sessions, and approvals stay strictly owned by each native Harness.

## 🏛️ Architecture

```mermaid
flowchart LR
  UI["Codex Desktop Native UI\n(Codex Refined Extension + Inline Delegation Drawer)"]
  UI -->|"Default Official Codex\n(Protected Direct Route)"| Stock["Stock Codex App-Server"]
  UI -->|"Selected Harness / Delegation / Team"| Host["Harness Mix Local Kernel\n(Host Runtime · Protocol Core · Delegation Engine)"]
  Host --> P["6 Primary Harnesses\nCodex · Claude · Antigravity · DeepSeek · Pi · OMP"]
  Host --> C["12 Compatibility Harnesses\nOpenCode · Grok · OpenClaw · Hermes · CodeBuddy · ..."]
  Host --> A["Custom ACP Registry\nAny ACP-Compatible Local Agent"]
```

## ✨ Supported Harnesses & Maintenance Tiers

**Actively Maintained (6)** — surfaced first in the composer picker and continuously adapted for upstream releases:

<table align="center">
  <tbody>
    <tr>
      <td align="center" width="120"><img src="src/assets/icons/codex-harness.svg" width="32" height="32" alt="Codex"><br><b>Codex</b><br><sub>Direct + Collab</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/claude-color.svg" width="32" height="32" alt="Claude Code"><br><b>Claude Code</b><br><sub>Agent SDK</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/antigravity-color.svg" width="32" height="32" alt="Antigravity"><br><b>Antigravity</b><br><sub>agy CLI</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/deepseek-color.svg" width="32" height="32" alt="DeepSeek Harness"><br><b>DeepSeek</b><br><sub>Web / ACP</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/pi.svg" width="32" height="32" alt="Pi"><br><b>Pi</b><br><sub>RPC Mode</sub></td>
      <td align="center" width="120"><img src="src/assets/icons/omp-color.svg" width="32" height="32" alt="Oh My Pi"><br><b>Oh My Pi</b><br><sub>RPC Mode</sub></td>
    </tr>
  </tbody>
</table>

<details>
<summary><b>Show 12 Compatibility-Only Harnesses (version-frozen baseline) + Custom ACP Extensions</b></summary>

<br>

<table align="center">
  <tbody>
    <tr>
      <td align="center" width="110"><img src="src/assets/icons/opencode-color.svg" width="26" height="26" alt="OpenCode"><br><sub>OpenCode</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/grok-color.svg" width="26" height="26" alt="Grok"><br><sub>Grok</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/openclaw-color.svg" width="26" height="26" alt="OpenClaw"><br><sub>OpenClaw</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/hermes-color.svg" width="26" height="26" alt="Hermes"><br><sub>Hermes</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/codebuddy-color.svg" width="26" height="26" alt="CodeBuddy"><br><sub>CodeBuddy</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/kiro-cli-color.svg" width="26" height="26" alt="Kiro CLI"><br><sub>Kiro CLI</sub></td>
    </tr>
    <tr>
      <td align="center" width="110"><img src="src/assets/icons/cursor.svg" width="26" height="26" alt="Cursor CLI"><br><sub>Cursor CLI</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/qoder-color.svg" width="26" height="26" alt="Qoder"><br><sub>Qoder</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/zcode-color.svg" width="26" height="26" alt="ZCode"><br><sub>ZCode</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/trae-color.svg" width="26" height="26" alt="Trae"><br><sub>Trae</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/cline-color.svg" width="26" height="26" alt="Cline"><br><sub>Cline</sub></td>
      <td align="center" width="110"><img src="src/assets/icons/kimi-code-moonshot.svg" width="26" height="26" alt="Kimi Code"><br><sub>Kimi Code</sub></td>
    </tr>
  </tbody>
</table>

> 🔌 **Custom ACP Registry**: Add any ACP-compatible local agent declaratively under **Settings → Connections** (with built-in presets for Claude Code ACP, Codex ACP, OpenCode ACP, and Goose ACP), live handshake probing, and local persistence.

</details>

## 🚀 Quick Start

### Install from npm (Recommended)

```powershell
npm install --global @harness-mix/cli
harness-mix
```

Upgrade to the latest release:

```powershell
npm update --global @harness-mix/cli
```

### Double-Click Installers (No Node.js Required)

Download per-platform installers from [GitHub Releases](https://github.com/emo-xiaoyu/harness-mix/releases) (`windows-x64/arm64` `.exe`, `macos-arm64/x64` `.dmg`). They bundle a private Node runtime and prebuilt Rust binaries; see the [Installer Guide](docs/installers.md) and [Cross-Platform Guide](docs/cross-platform.md) for macOS/Linux details.

## 🌟 Highlights

### 1. ⚡ Single-Call Multi-Topology Inline Delegation & Execution Drawer
- **Multi-topology orchestration (`delegate_agents`)**: Dispatch **Parallel**, **Sequential**, **DAG (`depends_on`)**, and **Review Loop** plans in one call with dependency validation, templated output forwarding, and worktree isolation.
- **Inline flow + slide-over detail drawer**: Renders a compact Preact Shadow DOM delegation group right inside the Codex timeline with a floating Hub Orb; click any delegated agent row to open the right-side **Execution Detail Drawer** showing live tool timelines, streaming output, elapsed duration, and inline follow-up prompts.

### 2. 🎨 Codex Refined Visual Polish & LobeHub Full-Color Icons
- **Quiet native craft**: Monochrome neutral main-window surfaces matching stock Codex Desktop in both Light and Dark modes, paired with Raycast-elevated Settings modals, command popovers, and pickers — adapted for Codex Desktop `26.1218`.
- **Full-color LobeHub & Phasor icons**: Rendered across the sidebar thread list, composer model pill, agent picker, `#` mention popover, and Settings pages.
- **30+ Built-in Skins**: HeiGe anime themes, Codex Styler, Dream Skin, Retro QQ Millennium Blue, and 12 classic editor palettes with dark-mode contrast protection and zero interaction intrusion.

### 3. 🔌 ACP-First Adapter Layer & Custom ACP Registry
- **Canonical ACP tool taxonomy**: Normalizes heterogeneous tool events into `read` / `edit` / `delete` / `move` / `search` / `execute` / `think` / `fetch` with structured file paths, line numbers, and summaries.
- **Declarative Custom ACP**: Configure, probe, and persist any local ACP agent directly from **Settings → Connections**.

### 4. 🔄 Cross-Harness Handoff & Actionable Agent Teams
- **4 Handoff Modes** (Continue / Run plan / Independent review / Re-analyze) with persisted redacted checkpoints, preserved Git state, and native session resume per Harness.
- **Durable Agent Teams**: Up to 6 named concurrent Harness members sharing a persisted dependency task graph and member mailboxes inside the in-stream Team Workbench (cancel / retry / reassign / follow-up / bounded interrupt wrap-up). Any shell-capable Harness can lead via the managed `agentteam` skill and `collaboration-cli.cjs` (see [CLI Collaboration Frontend](docs/cli-collaboration-design.md)).

### 5. 🧩 Full Native Capabilities

| Module | Capabilities | Entry Point |
| :--- | :--- | :--- |
| **🔍 Native Subagent Panel** | Inline cards for subagents spawned mid-turn across 16/18 Harnesses | Protocol streaming + native session-file scanning |
| **📚 History Import & `#` Mentions** | One-click import for Pi / Claude / Codex / CodeBuddy; `#` tabs for Agents / Sessions / Teams | Redacted on-demand paging via `get_session_info` / `list_session_messages` |
| **🧩 Native Skills & MCP** | Pre-creates skill roots for all 18 Harnesses; drag-and-drop install & remote HTTP/SSE MCP | Settings → Skills / MCP (Global & Project scopes) |
| **📋 Queue & Verification Gates** | Native Composer queue integration + `/gate` and `/verify` (`off` / `advisory` / `required`) | Protects isolated branch merges and pushes |
| **📊 Usage / Health / Storage** | 90-day positive-delta usage center, handshake diagnostics, crash-proof Schema v3 sharded storage | Settings → Usage / Health / Storage (zero credential access) |
| **🩹 Failure Taxonomy & Accounts** | Classifies connection / login / quota / rejected / service errors; Codex multi-account isolation | Settings → Accounts; capability-aware recovery actions |
| **🌐 ChatGPT Sidebar Bridge** | Redacts and injects current session context into a structured ChatGPT draft in one click | Web quick-chat panel |

## 🖼️ UI & Skin Previews

<p align="center">
  <img src="docs/images/codex-desktop-home.png" width="940" alt="Harness Mix in Codex Desktop">
</p>

<details>
<summary><b>Agent Team Workbench, Native Subagent Panel & Skin Showcase</b></summary>

<br>

<p align="center">
  <img src="docs/images/agent-team-workbench.png" width="940" alt="Agent Team Workbench">
</p>

<p align="center">
  <img src="docs/images/native-subagent-panel.png" width="940" alt="Native Subagent Panel">
</p>

<table align="center">
  <tr>
    <td align="center"><img src="src/assets/skins/heige/themes/miku-488137/hero.webp" width="380" alt="Miku theme"><br><sub>🎀 Miku</sub></td>
    <td align="center"><img src="src/assets/skins/heige/themes/genshin-night/hero.webp" width="380" alt="Genshin Night theme"><br><sub>🌌 Genshin Night</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="src/assets/skins/heige/themes/deepspace-star/hero.webp" width="380" alt="Deepspace Star theme"><br><sub>🌠 Deepspace Star</sub></td>
    <td align="center"><img src="src/assets/skins/heige/themes/wuthering-tide/hero.webp" width="380" alt="Wuthering Tide theme"><br><sub>🌊 Wuthering Tide</sub></td>
  </tr>
</table>

</details>

## 📋 Harness Support Matrix

> 💡 Every capability bit is honestly declared in each Adapter's `manifest`; the UI renders from real capabilities rather than name heuristics. See [Native ACP Deep Integration](docs/native-acp.md) and [Harness Management](docs/harness-management.md).

| Harness | Tier | Native Protocol | Stream | Think | Approval | Ask | Resume / Fork | Image | Skills | MCP | Native Subagents |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Codex** | 🟢 Active | `codex app-server --stdio` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Claude Code** | 🟢 Active | `@anthropic-ai/claude-agent-sdk` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Antigravity** | 🟢 Active | `agy` CLI (`stream-json` / Hook) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **DeepSeek** | 🟢 Active | Web Remote / Collab ACP | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Pi** | 🟢 Active | `pi --mode rpc` | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ➖ | ✅ |
| **Oh My Pi** | 🟢 Active | `omp --mode rpc` (`pi-family.js`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ➖ | ✅ |
| **OpenCode** | ⚪ Compat | `opencode serve` (HTTP / SSE) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **Grok** | ⚪ Compat | `grok agent stdio` (`_x.ai/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **OpenClaw** | ⚪ Compat | Gateway WebSocket Loopback | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Hermes** | ⚪ Compat | `hermes acp` | ✅ | ✅ | ✅ | ➖ | ✅ / ✅ | ✅ | ✅ | ✅ | ✅ |
| **CodeBuddy** | ⚪ Compat | `codebuddy --acp` (`_codebuddy.ai/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Kiro CLI** | ⚪ Compat | `kiro-cli acp` (`_kiro/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ✅ | ➖ | ✅ | ✅ | ➖ |
| **Cursor CLI** | ⚪ Compat | `cursor-agent acp` (`cursor/*`) | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ➖ | ✅ | ✅ | ✅ |
| **Qoder** | ⚪ Compat | `qoder --acp` | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **ZCode** | ⚪ Compat | `zcode.cjs app-server --stdio` | ✅ | ✅ | ✅ | ✅ | ✅ / ➖ | ✅ | ✅ | ➖ | ✅ |
| **Trae** | ⚪ Compat | Compatible ACP bridge | ✅ | ➖ | ✅ | ➖ | ✅ / ➖ | ➖ | ✅ | ✅ | ➖ |
| **Cline** | ⚪ Compat | `cline --acp` | ✅ | ✅ | ✅ | ➖ | ✅ / ➖ | ✅ | ✅ | ✅ | ✅ |
| **Kimi Code** | ⚪ Compat | `kimi acp` | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 / ➖ | 🟡 | ✅ | 🟡 | 🟡 |

## 💻 Running from Source & Verification

Requires Node.js `22.19+` or `24.x` (and Rust toolchain for `npm run build:native`). See [Native Codex Integration](docs/native-codex.md) for wiring and data directories.

```powershell
git clone https://github.com/emo-xiaoyu/harness-mix.git
cd harness-mix
npm install
npm start
```

Verification suite:

```powershell
npm run check
npm run typecheck:native-ui
npm run test:native-ui
npm run test:core-all
npm run e2e:native
npm run smoke:native-ui
```

Adapter live E2E runs:

```powershell
npm run e2e:pi
npm run e2e:dsh
npm run e2e:claude
npm run e2e:codex
```

## 📄 License

Dual-licensed under [Apache License 2.0](LICENSE) or [MIT](LICENSE-MIT), at your option. Third-party attributions are listed in [NOTICE](NOTICE).
