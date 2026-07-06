// Structured front-end commands produced by voice control requests.
//
// A command is the machine-readable half of a voice response: the spoken text
// is for the human, the command is for the Kind Robots front end. The relay bus
// carries these to any connected Serendipity view page, which applies them to
// its own stores (for example, turning a screen animation on).

export type CommandTarget = 'animation'

export type CommandAction = 'on' | 'off' | 'toggle' | 'clear'

export type SerendipityCommand = {
  target: CommandTarget
  action: CommandAction
  /** Friendly, spoken-word slug, e.g. "butterflies". */
  effect?: string
  /** Best-effort Kind Robots effect id, e.g. "butterfly-animation". */
  effectId?: string
  /** Preferred surface/region for the effect, e.g. "page". */
  surface?: string
  /** Short human-facing summary of what the command does. */
  spokenText: string
  source: 'serendipity-voice'
}
