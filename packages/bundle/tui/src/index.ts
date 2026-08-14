/**
 * Minimal interactive terminal driver for the dsh coding Agent.
 *
 * The bundle keeps presentation deliberately small: readline supplies one
 * prompt at a time, Session events stream assistant text and tool progress,
 * and the existing approval service asks for `y`/`N` when a tool needs it.
 *
 * @module @deepseek-ai/dsh-tui
 */

import { randomUUID } from 'node:crypto'
import { createInterface, type Interface } from 'node:readline/promises'
import { FiberState, type Context } from '@deepseek-ai/cordis'
import type { Agent, AgentHandle, ModelSelectionRef } from '@deepseek-ai/dsh-agent'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, ToolResultBlock } from '@deepseek-ai/dsh-llm'
import { SessionId, type Session, type SessionEvent } from '@deepseek-ai/dsh-session'
import type { ApprovalOutcome, ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import type {} from '@deepseek-ai/dsh-cmdline'
import type {} from '@deepseek-ai/cordis-plugin-loader'

/** Stable Cordis plugin name. */
export const name = 'tui-runner'

/** Services needed before the interactive runner can start. */
export const inject = ['agentDefaultModel', 'agents', 'sessions', 'tuiStartup']

/** Process streams used by the TUI; tests replace them with in-memory streams. */
export const internals: {
  input: NodeJS.ReadableStream
  output: NodeJS.WritableStream
  stderr: NodeJS.WritableStream
} = {
  input: process.stdin,
  output: process.stdout,
  stderr: process.stderr,
}

interface TurnDisplayState {
  turn: number
  assistantPrefix: boolean
  output: boolean
}

interface TuiState {
  readonly input: Interface
  readonly stop: AbortController
  agent?: Agent
  handle?: AgentHandle
  run?: Promise<void>
  turn?: TurnDisplayState | undefined
  running: boolean
  closing: boolean
  exitRequested: boolean
}

function write(stream: NodeJS.WritableStream, text: string): void {
  stream.write(text)
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1)}…`
}

function visibleText(blocks: readonly ContentBlock[]): string {
  return blocks
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('')
}

function toolResultText(block: ToolResultBlock): string {
  return visibleText(block.content)
}

function ensureTurn(state: TuiState, turn: number): TurnDisplayState {
  if (state.turn?.turn === turn) return state.turn
  const next: TurnDisplayState = { turn, assistantPrefix: false, output: false }
  state.turn = next
  return next
}

function finishLine(state: TuiState): void {
  if (state.turn?.output === true) write(internals.output, '\n')
  state.turn = undefined
}

function renderSessionEvent(state: TuiState, session: Session, event: SessionEvent): void {
  if (state.agent?.session !== session) return

  if (event.type === 'turn/start') {
    ensureTurn(state, event.data.turn)
    return
  }

  if (event.type === 'assistant/chunk') {
    const chunk = event.data.chunk
    if (chunk.type !== 'text-delta' || chunk.text === '') return
    const display = ensureTurn(state, event.data.turn)
    if (!display.assistantPrefix) {
      write(internals.output, '\nassistant> ')
      display.assistantPrefix = true
    }
    write(internals.output, chunk.text)
    display.output = true
    return
  }

  if (event.type === 'assistant/message') {
    const text = visibleText(event.data.message.content)
    const display = ensureTurn(state, event.data.turn)
    if (text !== '' && !display.assistantPrefix) {
      write(internals.output, '\nassistant> ' + text)
      display.assistantPrefix = true
      display.output = true
    }
    return
  }

  if (event.type === 'tool/call') {
    const display = ensureTurn(state, event.data.turn)
    if (display.output) write(internals.output, '\n')
    const args = truncate(event.data.arguments.replace(/\s+/g, ' '), 240)
    write(internals.output, `[tool] ${event.data.name}${args === '' ? '' : ` ${args}`}\n`)
    display.output = true
    return
  }

  if (event.type === 'tool/result') {
    const display = ensureTurn(state, event.data.turn)
    const block = event.data.message.content[0]
    const result = toolResultText(block)
    const marker = event.data.error === undefined && block.isError !== true ? 'tool result' : 'tool error'
    write(internals.output, `[${marker}]${result === '' ? '' : ` ${truncate(result.replace(/\s+/g, ' '), 240)}`}\n`)
    display.output = true
    return
  }

  if (event.type !== 'turn/end') return
  const display = state.turn
  const reason = event.data.reason
  if (reason.kind === 'error') {
    write(internals.stderr, `dsh tui: ${reason.error.code}: ${reason.error.message}\n`)
  } else if (reason.kind === 'aborted' && reason.reason.kind === 'user') {
    write(internals.output, '[cancelled]\n')
    if (display !== undefined) display.output = true
  } else if (reason.kind === 'blocked') {
    write(internals.output, '[blocked]\n')
    if (display !== undefined) display.output = true
  } else if (reason.kind === 'max-tokens') {
    write(internals.output, '[max tokens]\n')
    if (display !== undefined) display.output = true
  } else if (reason.kind === 'interrupted') {
    write(internals.output, '[interrupted]\n')
    if (display !== undefined) display.output = true
  }
  finishLine(state)
}

function requestExit(state: TuiState, exit: (code: number) => void, code: number): void {
  if (state.exitRequested) return
  state.exitRequested = true
  exit(code)
}

function combinedSignal(state: TuiState, request: ApprovalRequest): AbortSignal {
  return request.signal === undefined
    ? state.stop.signal
    : AbortSignal.any([state.stop.signal, request.signal])
}

function runnerActive(ctx: Context, state: TuiState): boolean {
  return !state.stop.signal.aborted && ctx.fiber.state === FiberState.ACTIVE
}

function runnerStopping(state: TuiState): boolean {
  return state.stop.signal.aborted || state.closing
}

async function askApproval(state: TuiState, request: ApprovalRequest): Promise<ApprovalOutcome> {
  const detail = request.reason === undefined ? '' : ` (${request.reason})`
  try {
    const answer = await state.input.question(
      `\nAllow ${request.toolName}${detail}? [y/N] `,
      { signal: combinedSignal(state, request) },
    )
    return answer.trim().toLowerCase() === 'y' ? 'allowed-once' : 'rejected'
  } catch (error) {
    if (state.stop.signal.aborted || request.signal?.aborted === true) return 'cancelled'
    throw error
  }
}

function printHelp(): void {
  write(internals.output, '\n/help  show this help\n/exit  leave the TUI\n/quit  leave the TUI\n')
}

async function run(ctx: Context, state: TuiState, exit: (code: number) => void): Promise<void> {
  await ctx.get('loader')?.await()
  if (!runnerActive(ctx, state)) return

  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  if (agents === undefined || defaultModel === undefined || sessions === undefined) return

  const selection = defaultModel.currentSelection()
  const created = await agents.create({
    sessionId: SessionId(`session-${randomUUID()}`),
    meta: { cwd: process.cwd() },
    agentOptions: { provider: selection.provider, model: selection.model },
    signal: state.stop.signal,
    setup: (agentCtx) => {
      const selected: ModelSelectionRef = { current: selection, assembled: undefined }
      installModelSelection(agentCtx, selected)
    },
  })
  if (!runnerActive(ctx, state)) {
    await created.dispose()
    return
  }
  state.handle = created
  state.agent = created.agent
  await state.agent.whenIdle()

  while (runnerActive(ctx, state) && !state.exitRequested) {
    let line: string
    try {
      line = await state.input.question('\n> ', { signal: state.stop.signal })
    } catch (error) {
      if (runnerStopping(state)) return
      throw error
    }
    const prompt = line.trim()
    if (prompt === '') continue
    if (prompt === '/help') {
      printHelp()
      continue
    }
    if (prompt === '/exit' || prompt === '/quit') {
      requestExit(state, exit, 0)
      return
    }

    state.running = true
    try {
      state.agent.followup(createUserMessage({
        content: [{ type: 'text', text: prompt }],
        source: { kind: 'user' },
      }))
      await state.agent.whenIdle()
      await sessions.flush(state.agent.session)
    } finally {
      state.running = false
    }
  }
}

/**
 * Mount the interactive terminal runner.
 * @param ctx - plugin context carrying the Agent, model, Session, approval, and launcher services.
 */
export function apply(ctx: Context): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) {
    throw new Error('tui-runner: the launcher must provide ctx.appExit before the tree mounts')
  }

  const state: TuiState = {
    input: createInterface({
      input: internals.input,
      output: internals.output,
      terminal: internals.input === process.stdin && internals.output === process.stdout
        && process.stdin.isTTY && process.stdout.isTTY,
    }),
    stop: new AbortController(),
    running: false,
    closing: false,
    exitRequested: false,
  }
  const onSigint = (): void => {
    if (state.running && state.agent !== undefined) {
      write(internals.output, '^C\n')
      state.agent.cancel({ kind: 'user' })
      return
    }
    requestExit(state, exit, 130)
  }
  const onClose = (): void => {
    if (!state.closing) requestExit(state, exit, 0)
  }
  state.input.on('SIGINT', onSigint)
  state.input.on('close', onClose)
  ctx.on('session/event', (session, event) => { renderSessionEvent(state, session, event) })
  ctx.on('approval/request', (request, next) => {
    if (state.agent === undefined || request.agent !== state.agent) return next()
    return askApproval(state, request)
  })
  ctx.effect(() => async () => {
    state.closing = true
    state.stop.abort()
    state.agent?.cancel({ kind: 'disposed' })
    state.input.close()
    await state.handle?.dispose()
    await state.run
  }, 'tui-runner: terminal lifecycle')

  state.run = run(ctx, state, exit).catch((error: unknown) => {
    if (state.closing || state.stop.signal.aborted) return
    write(internals.stderr, `dsh tui: ${error instanceof Error ? error.message : String(error)}\n`)
    requestExit(state, exit, 1)
  })
}
