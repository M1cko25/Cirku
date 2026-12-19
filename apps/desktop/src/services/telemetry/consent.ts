import type { PrivacyChoice } from '@/types/privacy'

export const PRIVACY_STORAGE_KEY = 'cirku.privacy.v1'

/** Nothing is on until the user says yes (ADR-069). */
export const DEFAULT_PRIVACY: PrivacyChoice = {
  asked: false,
  crashReports: false,
  usageStats: false,
}

export function parsePrivacy(raw: string | null): PrivacyChoice {
  if (!raw) return DEFAULT_PRIVACY
  try {
    const v = JSON.parse(raw) as Partial<PrivacyChoice>
    return {
      asked: v.asked === true,
      crashReports: v.crashReports === true,
      usageStats: v.usageStats === true,
    }
  } catch {
    return DEFAULT_PRIVACY
  }
}

export function loadPrivacy(
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): PrivacyChoice {
  try {
    return parsePrivacy(storage?.getItem(PRIVACY_STORAGE_KEY) ?? null)
  } catch {
    return DEFAULT_PRIVACY
  }
}

export function savePrivacy(
  choice: PrivacyChoice,
  storage: Pick<Storage, 'setItem'> | undefined = safeStorage(),
): void {
  try {
    storage?.setItem(PRIVACY_STORAGE_KEY, JSON.stringify(choice))
  } catch {
    // Storage full or blocked: the choice lasts for this session only.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** The text of "What is sent" (first-launch card and Settings → Privacy). */
export const WHAT_IS_SENT = {
  crashReports:
    'Crash reports: the error message and stack trace, the Cirku version and your operating system. File paths are shortened so your user name is not included. Never your projects, code, keys or files.',
  usageStats:
    'Anonymous usage stats: which features are used (for example "project started from a template") with the Cirku version and operating system. No account, no project content, no IP-based profile.',
} as const
