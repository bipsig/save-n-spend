// Today's Get started card (SNW-59), after Save n Spend's lib/onboarding. Every step's `done`
// comes from the account's data on each read, never from a stored flag, so deleting the only
// meal takes its tick away again. Only hiding the card is kept, per account (store/seen).
import type { Goals } from '@snack-n-sweat/types'
import type { FirstSteps } from '@/lib/api/contract'
import type { OutboxItem } from '@/lib/outbox'

export type StepKey = 'goals' | 'meal' | 'workout' | 'weight' | 'usualMeal'

export interface OnboardingStep {
  key: StepKey
  label: string
  /** Shown only for the first step still open. */
  hint: string
  route: '/goals' | '/food-entry' | '/workout-entry' | '/add-weight'
  done: boolean
}

interface Inputs {
  goals: Goals
  firstSteps: FirstSteps
  /** The offline queue: an entry waiting to sync already counts as done. */
  queued: readonly Pick<OutboxItem, 'kind' | 'status'>[]
}

const waiting = (queued: Inputs['queued'], kind: OutboxItem['kind']): boolean =>
  queued.some((i) => i.kind === kind && i.status === 'queued')

/** Goals first, since every target on Today reads from them; then the order a first day goes. */
export const buildSteps = ({ goals, firstSteps, queued }: Inputs): OnboardingStep[] => [
  {
    key: 'goals',
    label: 'Set your goals',
    hint: 'A daily target turns Today\'s ring into what\'s left. Every goal is optional.',
    route: '/goals',
    done: Object.values(goals).some((v) => v !== null),
  },
  {
    key: 'meal',
    label: 'Log your first meal',
    hint: 'Type what you ate the way you\'d say it. Today adds up the estimate.',
    route: '/food-entry',
    done: firstSteps.meal || waiting(queued, 'meal'),
  },
  {
    key: 'workout',
    label: 'Log a workout',
    hint: 'Shows an estimate of what it burned, beside what you ate.',
    route: '/workout-entry',
    done: firstSteps.workout || waiting(queued, 'workout'),
  },
  {
    key: 'weight',
    label: 'Add your weight',
    hint: 'Progress shows it as a trend, and workouts use it for their burned estimate.',
    route: '/add-weight',
    done: firstSteps.weight || waiting(queued, 'weight'),
  },
  {
    key: 'usualMeal',
    label: 'Save a usual meal',
    hint: 'Something you eat often? Once a meal is read, Save as a usual meal makes it one tap next time.',
    route: '/food-entry',
    done: firstSteps.usualMeal,
  },
]

export interface OnboardingProgress {
  steps: OnboardingStep[]
  completed: number
  total: number
  /** 0 to 1, for the bar. */
  share: number
  next: OnboardingStep | undefined
  allDone: boolean
}

export const progressOf = (steps: OnboardingStep[]): OnboardingProgress => {
  const completed = steps.filter((s) => s.done).length
  return { steps, completed, total: steps.length, share: completed / steps.length, next: steps.find((s) => !s.done), allDone: completed === steps.length }
}

/** The card waits for GET /me's `firstSteps`, which an older server leaves out. */
export interface CardGate {
  hidden: boolean
  /** This account's hidden flag has been read, so a stored Hide isn't overruled by the default. */
  seenReady: boolean
  allDone: boolean
}

export const showsGetStarted = (g: CardGate): boolean => g.seenReady && !g.hidden && !g.allDone
