// App lock (SNW-52), a copy of Save n Spend's lib/lock.ts in Snack n Sweat's own code. The
// biometric half sits apart from the gate so More can ask "can this phone do it?" before the
// switch turns on; the timing rules are pure, so they are tested without a phone.
import * as LocalAuthentication from 'expo-local-authentication'

export type LockCapability = {
  available: boolean
  /** What the phone offers, for the row's sub-line. */
  label: string
}

export const lockCapability = async (): Promise<LockCapability> => {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync())) return { available: false, label: 'Not supported on this phone' }
    if (!(await LocalAuthentication.isEnrolledAsync())) return { available: false, label: 'Set up Face ID or a passcode first' }
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync()
    const faceId = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)
    const touchId = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)
    const label = faceId ? 'Face ID on open' : touchId ? 'Touch ID on open' : 'Passcode on open'
    return { available: true, label }
  }
  catch {
    return { available: false, label: 'Not supported on this phone' }
  }
}

// Only whether it passed. The passcode fallback stays on, so a failed face scan can't strand
// anyone outside their own entries.
export const authenticate = async (reason: string): Promise<boolean> => {
  try {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel', disableDeviceFallback: false })
    return result.success
  }
  catch {
    return false
  }
}

/** Away at least the chosen delay locks; `0` locks on any trip out of the app. */
export const shouldLock = (awaySeconds: number, delaySeconds: number): boolean => awaySeconds >= delaySeconds

export type BootLockInputs = {
  /** The saved settings have been read. */
  settingsHydrated: boolean
  status: 'loading' | 'guest' | 'authed'
  /** Saved tokens: signed in, even while a cold server keeps GET /me from answering. */
  hasTokens: boolean
  appLock: boolean
}

/**
 * The launch decision: `null` while it can't be made yet, then whether to come up locked. A
 * saved session counts as signed in before GET /me answers, so a slow server never shows
 * Today's figures ahead of the lock.
 */
export const lockAtBoot = (s: BootLockInputs): boolean | null => {
  if (!s.settingsHydrated) return null
  if (s.status === 'loading' && !s.hasTokens) return null
  return s.appLock && (s.status === 'authed' || s.hasTokens)
}
