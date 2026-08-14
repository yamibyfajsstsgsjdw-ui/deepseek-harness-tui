# Agent Note: Minimal TUI profile

Status: implemented

[English](2026-08-14-minimal-tui-profile.md) | 中文

## 问题

Harness 已有直接执行一次任务的 CLI 和浏览器 profile，但没有一个简易终端界面，可以向同一个活动 Agent 连续发送多个编码任务并实时观察执行过程。首个终端界面需要复用现有的 Agent、Session、工具、审批和启动器生命周期，而不是再创建一套交互协议。

## 决策

仓库通过 `@deepseek-ai/dsh-tui` 在 `@deepseek-ai/dsh-base` 之上内置 `tui` profile。它的 `tui-runner` 使用默认模型和启动目录创建一个根 Agent，把每行非命令 readline 输入作为用户 follow-up，在每个从运行到空闲的回合后 flush Session，并在 `/exit`、`/quit`、EOF 或空闲时 Ctrl+C 通过 `ctx.appExit` 请求启动器关闭。

runner 只从 `assistant/chunk` 事件渲染可见的 assistant 文本。它从持久化 Session 事件中打印工具调用和限制长度的单行结果预览，不显示 reasoning 文本；终端标签位于模型可见对话之外。属于该 Agent 的审批请求复用已有的 `approval/request` waterfall；只有输入 `y` 才会批准，其他答案都会拒绝。

readline、Session 监听器、审批监听器和创建出的 Agent handle 都由 runner fiber 持有。释放时会中止输入、以 `disposed` 原因取消 Agent、关闭 readline，并等待 Agent handle。profile 关闭 HMR 并挂载 Code Mode worker 能力，以满足直接编码组合包的执行需求。

## Alternatives considered

**通过 `dsh plugin` 安装外部 profile：** 首个可用界面没有采用这种方式，因为仓库自身的 CLI 应该允许 checkout 直接运行 `pnpm dsh --profile tui`，不需要再执行一次插件安装。该 bundle 仍是普通可安装 profile 包，因此以后可以移到仓库外。

**浏览器或 client UI 包：** 没有采用，因为用户需要的是终端编码会话，仓库已经由 `dsh-web-app` 负责浏览器界面。复用该界面会增加 transport 和前端依赖，但不会改善首个终端循环。

**全屏 TUI 框架：** 暂缓，因为 readline 循环已经足以验证 Agent 驱动、流式输出、工具可见性、审批、取消和释放。等这些契约有真实用户后，可以在同一个 Session 事件消费者之上增加更丰富的渲染器。

## Consequences

`tui` profile 成为安装所属的正式 profile，并让 CLI 增加对 TUI bundle 的依赖。该界面目前只支持一个活动会话，没有恢复/历史选择器、Markdown 渲染、文件树、状态栏或分层快捷键。工具和结果预览固定限制为 240 个字符，reasoning 文本不会显示。

TUI 不增加模型可见的 prompt 或 transcript 词汇。持久化 Session 事件仍是输出来源，模型行为继续由现有 capability seam 负责。在 dsh 启动器之外挂载 runner 的宿主必须在激活前提供 `ctx.appExit`。

## Testing

TUI 包测试通过真实命令行适配器解析应用命令，并使用确定性的脚本响应驱动真实 Agent 和 Session registry。runner 测试观察终端输出、工具进度和干净的 `/exit` 路径；包的类型检查已加入 host 项目引用。
