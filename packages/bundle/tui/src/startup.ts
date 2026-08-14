/**
 * The TUI command-line provider. It owns the TUI profile's small command
 * surface and publishes a service only after command-line parsing succeeds.
 *
 * @module @deepseek-ai/dsh-tui/startup
 */

import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'

/** Stable Cordis plugin name. */
export const name = 'tui-startup'

/** Service required before the TUI command can be parsed. */
export const inject = ['cmdlineArgs']

/** Service published after the TUI command has accepted its arguments. */
export const TUI_STARTUP_SERVICE = 'tuiStartup'

/** Values consumed by the TUI runner's lazy dependency. */
export interface TuiStartupValues {
  /** Marks that this invocation selected the interactive TUI. */
  interactive: true
}

/**
 * Build the TUI command.
 * @returns a fresh command instance for one Loader composition.
 */
function tuiCommand(): Command {
  return new Command()
    .name('dsh --profile tui')
    .description('Run an interactive coding agent in the terminal.')
    .helpOption('-h, --help', 'show this help')
    .addHelpText('after', `
Commands:
  /help       show the short command list
  /exit       leave the TUI
  /quit       leave the TUI

Press Ctrl+C to cancel the current turn, or exit while idle.
`)
}

/**
 * Parse the TUI invocation and publish its startup marker.
 * @param ctx - plugin context carrying the launcher's command-line services.
 */
export function apply(ctx: Context): void {
  const program = tuiCommand()
  program.action(() => {
    ctx.provide(TUI_STARTUP_SERVICE, { interactive: true } satisfies TuiStartupValues)
  })
  parseCmdline(ctx, program)
}
