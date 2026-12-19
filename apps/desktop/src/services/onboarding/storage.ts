import type { OnboardingState } from '@/types/onboarding'

export const ONBOARDING_STORAGE_KEY = 'cirku.onboarding.v1'
export const DEFAULT_ONBOARDING: OnboardingState = { tourDone: false, lessonChecked: [] }

export function parseOnboarding(raw: string | null): OnboardingState {
  if (!raw) return DEFAULT_ONBOARDING
  try {
    const v = JSON.parse(raw) as Partial<OnboardingState>
    return {
      tourDone: v.tourDone === true,
      lessonChecked: Array.isArray(v.lessonChecked)
        ? v.lessonChecked.filter((x): x is string => typeof x === 'string').slice(0, 50)
        : [],
    }
  } catch {
    return DEFAULT_ONBOARDING
  }
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function loadOnboarding(): OnboardingState {
  try {
    return parseOnboarding(storage()?.getItem(ONBOARDING_STORAGE_KEY) ?? null)
  } catch {
    return DEFAULT_ONBOARDING
  }
}

export function saveOnboarding(state: OnboardingState): void {
  try {
    storage()?.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Lasts for this session only.
  }
}
