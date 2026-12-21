/** Types of the mounting UI (Phase 9 UI v1, section B). */

/** One board of a stack, bottom (the base board) first. */
export interface MountStackLayer {
  readonly id: string
  /** Name of the placed part ("Motor shield 1"). */
  readonly name: string
  /** What it is ("Motor shield"), from the catalog. */
  readonly label: string
  /** True for the part the inspector shows. */
  readonly current: boolean
}

/** A pin a mounted board uses for a job of its own. */
export interface MountPinUse {
  /** Pin of the board ("D10"). */
  readonly pinId: string
  readonly job: string
  /** Set when another mounted board uses the same host pin. */
  readonly conflict: { readonly message: string; readonly withNames: readonly string[] } | null
}

export interface MountInspectorModel {
  /** "Mounted on: Uno (U2)" parts: set for a mounted board. */
  readonly mountedOn: { readonly id: string; readonly name: string; readonly label: string } | null
  /** The whole stack, base first; empty when the part is not in a stack. */
  readonly stack: readonly MountStackLayer[]
  readonly pinsUsed: readonly MountPinUse[]
  /** Short name used in the pins-used line ("Ethernet"). */
  readonly boardLabel: string
  /** Problems of this board that are not pin conflicts (wrong host, voltage). */
  readonly otherProblems: readonly string[]
}
