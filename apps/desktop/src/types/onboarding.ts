export interface TourStep {
  readonly id: 'parts' | 'viewport' | 'wire' | 'code' | 'run'
  /** `data-tour` attribute of the element the tip points at. */
  readonly target: string
  readonly title: string
  readonly body: string
  /** Which side of the target the tip sits on. */
  readonly side: 'right' | 'left' | 'bottom' | 'top'
}

export interface LessonStep {
  readonly id: string
  readonly title: string
  readonly detail: string
}

export interface OnboardingState {
  /** The first-run tour was finished or skipped; it does not open again by itself. */
  readonly tourDone: boolean
  readonly lessonChecked: readonly string[]
}
