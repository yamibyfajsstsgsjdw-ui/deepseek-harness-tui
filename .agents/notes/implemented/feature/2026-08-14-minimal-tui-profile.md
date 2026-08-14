# Agent Note: Minimal TUI profile

Status: implemented

English | [中文](2026-08-14-minimal-tui-profile.zh.md)

## Problem

The harness has a direct one-shot CLI and a browser profile, but no small terminal surface for sending several coding prompts to one live Agent and watching its work as it happens. A first terminal surface needs to reuse the existing Agent, Session, tool, approval, and launcher lifecycle instead of creating a second interaction protocol.

## Decision

The repository ships `@deepseek-ai/dsh-tui` as a built-in `tui` profile over `@deepseek-ai/dsh-base`. Its `tui-runner` creates one root Agent with the default model and invoking directory, submits each non-command readline line as a user follow-up, flushes the Session after every idle-to-idle turn, and requests launcher shutdown through `ctx.appExit` for `/exit`, `/quit`, EOF, and idle Ctrl+C.

The runner renders only visible assistant text from `assistant/chunk` events. It prints tool calls and bounded single-line result previews from durable Session events, leaves reasoning text hidden, and displays terminal labels outside the model-visible conversation. Approval requests for the owned Agent use the existing `approval/request` waterfall; only `y` grants the request, and other answers reject it.

Readline, the Session listener, the approval listener, and the created Agent handle are owned by the runner fiber. Disposal aborts input, cancels the Agent with the `disposed` cause, closes readline, and awaits the Agent handle. The profile disables HMR and mounts Code Mode's worker capability, matching the direct coding bundle's execution needs.

## Alternatives considered

**An external profile installed through `dsh plugin`:** Not chosen for the first usable surface because the repository's own CLI should let a checkout run `pnpm dsh --profile tui` without a second plugin installation step. The bundle remains a normal installable profile package, so the same patch layer can move out of the repository later.

**A browser or client UI package:** Not chosen because the requested interaction is a terminal coding session and the repository already owns the browser surface in `dsh-web-app`. Reusing that surface would add a transport and frontend dependency without improving the first terminal loop.

**A full-screen TUI framework:** Deferred because a readline loop is sufficient to validate Agent driving, streaming output, tool visibility, approvals, cancellation, and teardown. A richer renderer can be added around the same Session event consumer once those contracts have a real user.

## Consequences

The `tui` profile is a first-class installation-owned profile and adds a CLI dependency on the TUI bundle. The surface supports one live session only; it has no resume/history selector, Markdown renderer, file tree, status bar, or layered keybindings. Tool and result previews are intentionally limited to 240 characters, and reasoning text is not shown.

The TUI adds no model-visible prompt or transcript vocabulary. Durable Session events remain the source for output and the existing capability seams remain responsible for model behavior. A host other than the dsh launcher must provide `ctx.appExit` before mounting the runner.

## Testing

The TUI package tests parse its app command through the real command-line adapter and drive the real Agent and Session registries with a deterministic scripted response. The runner test observes the terminal output, tool progress, and clean `/exit` path; the package typecheck is included in the host project references.
