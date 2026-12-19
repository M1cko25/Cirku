/** What the status-bar "CPU budget" chip shows while simulating (Phase 7.3, Phase 7 UI v1 F). */
export interface CpuBudgetInput {
  /** Boards that run firmware: Arduino-family boards plus Raspberry Pis. */
  readonly boards: number
  /** Simulation speed the user asked for (0.25 … 4). */
  readonly speed: number
  /** Measured simulated time per real time, 0 until the first measurement. */
  readonly realTimeRatio: number
  /** True when the graphics profile is not already the lightest. */
  readonly canLowerGraphics: boolean
}

export interface CpuBudget {
  /** e.g. "3 boards · 1.0× real time". */
  readonly text: string
  /** amber when the simulation falls behind the speed that was asked for. */
  readonly tone: 'ok' | 'behind'
  /** Hover tips, empty when everything is fine. */
  readonly tips: readonly string[]
}
