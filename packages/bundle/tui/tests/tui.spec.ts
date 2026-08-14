import { PassThrough, Writable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent, AgentHandle, CreateAgentOptions } from '@deepseek-ai/dsh-agent'
import AgentDefaultModelConfig from '@deepseek-ai/dsh-agent-default-model'
import { CallId, createAssistantMessage, createToolResultMessage } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session'
import type { Session, UserMessage } from '@deepseek-ai/dsh-session'
import { apply, internals } from '../src/index.ts'

const originalInternals = { ...internals }

afterEach(() => { Object.assign(internals, originalInternals) })

interface Script {
  afterPrompt(session: Session, message: UserMessage): Promise<void> | void
}

function appendTurn(session: Session, message: UserMessage): void {
  const callId = CallId('tui-call')
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('user/message', message, { surfaceOp: 'append' })
  session.append('assistant/chunk', {
    turn: 1,
    step: 1,
    chunk: { type: 'text-delta', index: 0, text: 'I will inspect the project.' },
  })
  session.append('tool/call', {
    turn: 1,
    step: 1,
    callId,
    name: 'shell',
    arguments: '{"command":"pwd"}',
  })
  session.append('tool/result', {
    turn: 1,
    step: 1,
    message: createToolResultMessage({
      callId,
      content: [{ type: 'text', text: 'C:/workspace' }],
      isError: false,
    }),
  }, { surfaceOp: 'append' })
  session.append('assistant/chunk', {
    turn: 1,
    step: 1,
    chunk: { type: 'text-delta', index: 0, text: ' The workspace is ready.' },
  })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [{ type: 'text', text: 'I will inspect the project. The workspace is ready.' }],
      source: { provider: 'test-provider', model: 'test-model' },
    }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
}

/**
 * Mount the real Agent and Session registries around a scripted Agent loop.
 * The TUI runner and its readline path stay real; only the model response is
 * deterministic test input.
 * @param script - durable events emitted after the TUI submits a prompt.
 * @returns the mounted context and its captured process effects.
 */
async function boot(script: Script): Promise<{
  ctx: Context
  output: () => string
  error: () => string
  exited: Promise<number>
}> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentDefaultModelConfig, { provider: 'test-provider', model: 'test-model' })

  ctx.provide('tuiStartup', { interactive: true })
  let output = ''
  let error = ''
  const outputStream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      output += chunk.toString()
      callback()
    },
  })
  const errorStream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      error += chunk.toString()
      callback()
    },
  })
  const input = new PassThrough()
  internals.input = input
  internals.output = outputStream
  internals.stderr = errorStream

  ctx.agents.setFactory({
    async createAgent(ownerCtx: Context, options: CreateAgentOptions): Promise<AgentHandle> {
      const session = ctx.sessions.create(options.sessionId, {
        ...options.meta === undefined ? {} : { meta: options.meta },
      })
      let idle = Promise.resolve()
      const agent = {} as Agent
      const agentCtx = ownerCtx.extend({ agent })
      Object.assign(agent, {
        id: session.id,
        options: options.agentOptions ?? {},
        session,
        inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
        status: 'idle',
        ctx: agentCtx,
        cancel: () => {},
        runMaintenance: () => Promise.reject(new Error('not used')),
        send: () => {},
        followup: (message: UserMessage) => {
          agent.inbox.append('next-turn', message)
          idle = Promise.resolve().then(() => script.afterPrompt(session, message))
        },
        steer: () => {},
        inject: () => {},
        whenIdle: () => idle,
      } satisfies Partial<Agent>)
      await options.setup?.(agentCtx)
      ctx.agents.register(agent)
      return { agent, dispose: () => Promise.resolve() }
    },
    resume: () => Promise.reject(new Error('not used')),
  })

  const exited = new Promise<number>((resolve) => { ctx.provide('appExit', resolve) })
  apply(ctx)
  setTimeout(() => {
    input.write('inspect the project\n')
    setTimeout(() => { input.write('/exit\n') }, 10)
  }, 10)
  return { ctx, output: () => output, error: () => error, exited }
}

describe('tui runner', () => {
  it('renders streamed assistant text, tool progress, flushes the session, and exits from /exit', async () => {
    const test = await boot({ afterPrompt: appendTurn })

    expect(await test.exited, test.error()).toBe(0)
    expect(test.output()).toContain('assistant> I will inspect the project.')
    expect(test.output()).toContain('The workspace is ready.')
    expect(test.output()).toContain('[tool] shell {"command":"pwd"}')
    expect(test.output()).toContain('[tool result] C:/workspace')
    expect(test.error()).toBe('')
    await test.ctx.fiber.dispose()
  })
})
