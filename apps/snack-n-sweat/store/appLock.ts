// Whether the lock screen is up (SNW-52), the one copy every reader trusts: the lock layer
// draws from it, and the What's new sheet and reminder taps wait on it. Kept outside React so
// it changes at the moment the app state does, not a render later (SNW-62: a reminder tap on
// a warm app was routed while the lock still read "unlocked").
//
// `locked` is null while it can't be known: before this launch's decision, and while the app
// is away with App lock on, since the lock may be due when it comes back. Readers act only on
// `false`, so nothing can route under a lock that is about to go up.
// No native import, so the reminder bridge and the tests can read it anywhere.
import { create } from 'zustand'

/** Away at least the chosen delay locks; `0` locks on any trip out of the app. */
export const shouldLock = (awaySeconds: number, delaySeconds: number): boolean => awaySeconds >= delaySeconds

type LockState = {
  locked: boolean | null
  /** This launch's decision has been made (lib/lock `lockAtBoot`). */
  decided: boolean
  /** When the app left the foreground; null while it is in front. */
  awaySince: number | null
}

export const useAppLock = create<LockState>(() => ({ locked: null, decided: false, awaySince: null }))

type Lockable = { lockOn: boolean; signedIn: boolean }

/** Called once per launch, when the boot decision is made. */
export const decideAtBoot = (lockNow: boolean): void => {
  if (useAppLock.getState().decided) return
  useAppLock.setState({ decided: true, locked: lockNow })
}

/** The app turned inactive or went to the background (not for a prompt it asked for). */
export const leftForeground = (now: number, s: Lockable): void => {
  const { awaySince, locked } = useAppLock.getState()
  useAppLock.setState({
    awaySince: awaySince ?? now,
    // A lock that may be due on return reads unknown from now on, before any tap can arrive.
    locked: locked === false && s.lockOn && s.signedIn ? null : locked,
  })
}

/** The app is active again: the lock goes up when it was away at least the chosen delay. */
export const cameBack = (now: number, s: Lockable & { delaySeconds: number }): void => {
  const { awaySince, locked, decided } = useAppLock.getState()
  if (awaySince === null) return
  const away = (now - awaySince) / 1000
  if (!decided) {
    useAppLock.setState({ awaySince: null })
    return
  }
  const due = s.lockOn && s.signedIn && shouldLock(away, s.delaySeconds)
  useAppLock.setState({ awaySince: null, locked: locked === true || due })
}

/** Face ID passed. */
export const unlocked = (): void => useAppLock.setState({ locked: false, awaySince: null })

/** The lock was turned off, or the session ended: nothing is left to lock. */
export const lifted = (): void => {
  if (useAppLock.getState().decided) useAppLock.setState({ locked: false })
}

/** Whether a tapped reminder may open its screen now (design section 7: after the unlock). */
export const tapMayRoute = (s: { locked: boolean | null; signedIn: boolean; consentCurrent: boolean }): boolean =>
  s.locked === false && s.signedIn && s.consentCurrent
