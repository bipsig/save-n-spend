import type { AppStateStatus } from 'react-native'

/**
 * Whether the plain cover goes up for this app state (SNW-53). iOS takes the app-switcher
 * snapshot as the app turns `inactive`, so the cover is drawn then. Unlike Save n Spend it
 * shows whenever someone is signed in, lock and privacy mode or not (ruling Q10): Food names
 * what was eaten in words. The Face ID prompt also turns the app inactive; it is left alone so
 * the prompt has the lock screen behind it.
 */
export const coversScreen = (next: AppStateStatus, s: { signedIn: boolean; prompting: boolean }): boolean =>
  s.signedIn && !s.prompting && (next === 'inactive' || next === 'background')
