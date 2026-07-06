// Structured front-end commands produced by voice requests.
//
// A command is the machine-readable half of a voice response: the spoken text
// is for the human, the command is for the Kind Robots front end. The relay bus
// carries these to any connected Serendipity view page, which applies them to
// its own stores (turning a screen animation on, switching the theme, or
// surfacing an art draft).

export type CommandTarget = 'animation' | 'theme' | 'art'

export type CommandAction = 'on' | 'off' | 'toggle' | 'clear' | 'set' | 'draft'

export type SerendipityCommand = {
  target: CommandTarget
  action: CommandAction

  // animation
  /** Friendly, spoken-word slug, e.g. "butterflies". "surprise" picks at random. */
  effect?: string
  /** Best-effort Kind Robots effect id, e.g. "butterfly-animation". */
  effectId?: string
  /** Preferred surface/region for the effect, e.g. "page". */
  surface?: string

  // theme
  /** Requested theme name, e.g. "synthwave". */
  theme?: string

  // art (draft only — never generates or publishes from voice alone)
  prompt?: string
  style?: string
  size?: string
  gallery?: string

  /** Short human-facing summary of what the command does. */
  spokenText: string
  source: 'serendipity-voice'
}
