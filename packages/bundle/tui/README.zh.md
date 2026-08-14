# `@deepseek-ai/dsh-tui`

[English](README.md) | 中文

dsh 交互式编码终端组合包。它的 [`cordis.patch.yml`](cordis.patch.yml) 叠加在 [`dsh-base`](../base/README.md) 上，设置编码 persona、关闭 HMR、挂载 Code Mode worker，并插入基于 readline 的 `tui-runner`。

在仓库根目录运行已构建的 CLI：

```sh
pnpm run build
pnpm dsh --profile tui
```

该 profile 使用配置的默认模型创建一个根 Agent，并将启动目录作为工作区。每一行普通输入都会成为一条用户消息；assistant 文本会实时输出，工具调用和简短结果预览会显示在回合之间，每回合结束后都会 flush Session。内置 `/help`、`/exit` 和 `/quit` 命令。回合运行时按 Ctrl+C 会取消当前回合；TUI 空闲时按 Ctrl+C 会以 130 退出。

工具审批复用现有的 `approval/request` 事件。TUI 只有在输入 `y` 时批准，其他答案（包括空输入）都会拒绝。reasoning 分片不会显示。工具参数和结果预览会压成单行，并限制为 240 个字符。

## 模型体验

### TUI 交互

#### 模型看到的内容

`TUI` 不增加模型可见的 prompt 区段或用户消息包装。模型接收与直接 Agent 相同的 `base persona`、工具和持久化会话事件；终端标签、审批问题和输出截断只属于面向人的渲染器。

#### Token 影响

TUI 渲染不会增加模型可见的 token；token 用量来自 base persona、工具和持久化会话事件。

#### KV Cache 影响

TUI 保留配置的 Agent 生成的请求前缀，并且不会添加请求前缀内容。

## 已知限制与暂缓工作

- **单个活动会话：** profile 只创建一个根 Agent，不支持恢复或切换会话。
- **Readline 展示：** 当前只是简单终端流，不包含 Markdown 渲染、文件树、状态栏、滚动导航或快捷键层。
- **启动器所有权：** `ctx.appExit` 由 dsh 启动器提供；在其他宿主中挂载 runner 时，如果宿主不提供退出请求，runner 会在激活时明确失败。
