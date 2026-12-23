import {
  potCapacityL,
  tankCapacityL,
  type PlantPot,
  type WaterItem,
  type WaterTank,
} from '@cirku/project-format'
import type { WaterState } from '@cirku/sim-core'

/** What one press of a tank button does while running (Water Simulation v1, B). */
export const ADD_DIRT_NTU = 300
export const ADD_SALT_PPT = 5
const ADD_WATER_SHARE = 0.1

/** One press of "Add water": a tenth of what fits. */
export function addWaterL(item: WaterTank | PlantPot): number {
  return ADD_WATER_SHARE * (item.kind === 'tank' ? tankCapacityL(item) : potCapacityL(item))
}

/** "1.4", "0.05" or "320": enough digits to see a small tank change. */
export function formatLitres(litres: number): string {
  if (litres >= 100) return String(Math.round(litres))
  return String(Math.round(litres * (litres < 1 ? 100 : 10)) / (litres < 1 ? 100 : 10))
}

/** Right side of a World panel row: "1.4 / 2 L", "soil 32 %" or "open". */
export function waterItemReading(item: WaterItem, live?: WaterState['items'][string]): string {
  switch (item.kind) {
    case 'tank':
      return `${formatLitres(live?.litres ?? item.litres)} / ${formatLitres(tankCapacityL(item))} L`
    case 'pot':
      return `soil ${Math.round(live?.soilMoisturePct ?? item.soilMoisturePct)} %`
    case 'tap':
      return (live?.open ?? item.open !== false) ? 'open' : 'closed'
  }
}
