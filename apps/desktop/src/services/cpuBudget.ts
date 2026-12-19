import type { CpuBudget, CpuBudgetInput } from '@/types/cpuBudget'

/** Behind when the sim runs at less than this share of the requested speed. */
export const BEHIND_SHARE = 0.9

/** The status-bar CPU budget chip: how many boards run and whether the sim keeps up. */
export function describeCpuBudget(input: CpuBudgetInput): CpuBudget {
  const { boards, speed, realTimeRatio, canLowerGraphics } = input
  // Before the first measurement assume the sim keeps up.
  const ratio = realTimeRatio > 0 ? realTimeRatio : speed
  const behind = realTimeRatio > 0 && ratio < speed * BEHIND_SHARE
  const text = `${boards} ${boards === 1 ? 'board' : 'boards'} · ${ratio.toFixed(1)}× real time`
  if (!behind) return { text, tone: 'ok', tips: [] }

  const tips: string[] = []
  if (speed > 1) tips.push(`Lower the speed (you asked for ${speed}×).`)
  if (boards > 1)
    tips.push('Remove boards you are not using, or pause the ones you are not watching.')
  tips.push('Long delay() loops cost real time on AVR boards; shorter loops help.')
  if (canLowerGraphics) tips.push('Settings → Graphics → Low frees time for the simulation.')
  return { text, tone: 'behind', tips }
}
