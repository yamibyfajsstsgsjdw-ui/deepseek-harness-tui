# `@deepseek-ai/dsh-tui`

English | [中文](README.zh.md)

The dsh interactive coding terminal bundle. [`cordis.patch.yml`](cordis.patch.yml) rides over [`dsh-base`](../base/README.md), sets the coding persona, disables HMR, mounts Code Mode's worker capability, and inserts this package's readline-based `tui-runner`.

Run the built CLI from the repository root:

```sh
pnpm run build
pnpm dsh --profile tui
```

The profile creates one root Agent with the configured default model and the invoking directory as its workspace. Each non-command line becomes a user message; assistant text streams as it arrives, tool calls and short result previews are printed between turns, and the Session is flushed after every turn. `/help`, `/exit`, and `/quit` are built in. Ctrl+C cancels a running turn and exits with code 130 when the TUI is idle.

Tool approvals use the existing `approval/request` event. The TUI accepts only `y` as an approval and rejects every other answer, including an empty answer. Reasoning deltas are not printed. Tool arguments and result previews are single-line displays capped at 240 characters.

## Model Experience

### TUI interaction

#### What the model sees

The `TUI` adds no model-visible prompt section or user-message wrapper. The model receives the same `base persona`, tools, and durable conversation events as a direct Agent; terminal labels, approval questions, and output truncation belong only to the human-facing renderer.

#### Token effect

TUI rendering adds no model-visible tokens; token usage comes from the base persona, tools, and durable conversation events.

#### KV Cache effect

The TUI preserves the request prefix produced by the configured Agent and adds no request-prefix content.

## Known Limitations and Deferred Work

- **One live session:** the profile creates one root Agent and does not resume or switch sessions.
- **Readline presentation:** output is a simple terminal stream without Markdown rendering, a file tree, a status bar, scrollback navigation, or keybinding layers.
- **Launcher ownership:** `ctx.appExit` is supplied by the dsh launcher; booting the runner in another host fails loud until that host provides the exit request.
