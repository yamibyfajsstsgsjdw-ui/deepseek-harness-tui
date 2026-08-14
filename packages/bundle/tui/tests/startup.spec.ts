import { Context } from '@deepseek-ai/cordis'
import { provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { afterEach, describe, expect, it } from 'vitest'
import { apply, TUI_STARTUP_SERVICE } from '../src/startup.ts'

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

describe('tui command-line provider', () => {
  it('publishes the interactive marker for an empty invocation', () => {
    const ctx = new Context()
    contexts.push(ctx)
    provideCmdline(ctx, { args: [], exit: () => {} })

    apply(ctx)

    expect(ctx.get(TUI_STARTUP_SERVICE)).toEqual({ interactive: true })
  })

  it('routes help through the launcher exit request without publishing the runner service', () => {
    const ctx = new Context()
    contexts.push(ctx)
    const exits: number[] = []
    provideCmdline(ctx, { args: ['--help'], exit: code => exits.push(code) })

    apply(ctx)

    expect(exits).toEqual([0])
    expect(ctx.get(TUI_STARTUP_SERVICE)).toBeUndefined()
  })
})
