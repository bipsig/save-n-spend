import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Keyboard, Platform, StyleSheet, View } from 'react-native'
import type { AppStateStatus } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { FullWindowOverlay } from 'react-native-screens'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import GlowBackground from './GlowBackground'
import Logomark from './Logomark'
import { coversScreen } from '@/lib/appCover'
import { haptics } from '@/lib/haptics'
import { authenticate, lockAtBoot } from '@/lib/lock'
import { cameBack, decideAtBoot, leftForeground, lifted, unlocked, useAppLock } from '@/store/appLock'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { colors, spacing } from '@/theme'

// On iOS the lock draws in its own layer on the window, above the sheet portal and the modal
// routes (Add a meal), which are drawn after this tree.
const LockLayer: React.ElementType<{ children: React.ReactNode }> = Platform.OS === 'ios' ? FullWindowOverlay : Fragment

const signedIn = () => !!useSession.getState().tokens

// A system sheet the app asked for (Face ID to turn the lock on, the notification permission)
// turns the app inactive too; it is treated as the unlock prompt is: no cover, not "away".
let systemPrompts = 0
export const withoutCover = async <T,>(run: () => Promise<T>): Promise<T> => {
  systemPrompts += 1
  try {
    return await run()
  }
  finally {
    systemPrompts -= 1
  }
}

// SNW-52 and SNW-53, as Save n Spend's AppLockGate: the lock draws OVER the app, so unlocking
// puts the user back where they were, and the same picture without the Unlock part is the
// app-switcher cover. It wraps the wake gate, so a cold server never shows figures first.
export default function AppLockGate({ children }: { children: React.ReactNode }) {
  const status = useSession((s) => s.status)
  const hasTokens = useSession((s) => !!s.tokens)
  const settingsHydrated = useSettings((s) => s.hydrated)
  const appLock = useSettings((s) => s.appLock)

  // store/appLock decides; this only draws it.
  const locked = useAppLock((s) => s.locked === true)
  const [covered, setCovered] = useState(false)
  const [prompting, setPrompting] = useState(false)
  const [failed, setFailed] = useState(false)
  // The Face ID prompt turns the app inactive, which would otherwise read as leaving.
  const promptingRef = useRef(false)
  // Bumped on each return, re-keying the layer so it is re-added above anything presented since.
  const [raised, setRaised] = useState(0)

  const unlock = useCallback(async () => {
    if (promptingRef.current) return
    promptingRef.current = true
    setPrompting(true)
    setFailed(false)
    const ok = await authenticate('Unlock Snack n Sweat')
    promptingRef.current = false
    setPrompting(false)
    if (ok) unlocked()
    else {
      haptics.error()
      setFailed(true)
    }
  }, [])

  // Spent once per launch, so signing in or switching the lock on from More never re-locks.
  useEffect(() => {
    const lockNow = lockAtBoot({ settingsHydrated, status, hasTokens, appLock })
    if (lockNow !== null) decideAtBoot(lockNow)
  }, [settingsHydrated, status, hasTokens, appLock])

  // Turning the lock off, or signing out, lifts a standing lock.
  useEffect(() => {
    if (!appLock || !hasTokens) lifted()
  }, [appLock, hasTokens])

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      const prompting = promptingRef.current || systemPrompts > 0
      setCovered(coversScreen(next, { signedIn: signedIn(), prompting }))
      // Neither prompt counts as leaving the app, or one that ends would lock it straight away.
      if (prompting) return
      const { appLock: lockOn, autoLockSeconds } = useSettings.getState()
      if (next === 'background' || next === 'inactive') {
        leftForeground(Date.now(), { lockOn, signedIn: signedIn() })
        return
      }
      if (next !== 'active') return
      setRaised((n) => n + 1)
      cameBack(Date.now(), { lockOn, signedIn: signedIn(), delaySeconds: autoLockSeconds })
    }
    const sub = AppState.addEventListener('change', onChange)
    return () => sub.remove()
  }, [])

  // Prompt as soon as the lock goes up: raise the phone and it unlocks.
  useEffect(() => {
    if (locked && !failed) void unlock()
  }, [locked, failed, unlock])

  // A focused field keeps its keyboard above every layer, and keys would land in the hidden form
  // (SNW-62). So the field loses focus as the lock goes up, and any keyboard that tries to come
  // up under the lock afterwards (iOS restoring a field, a screen focusing itself) goes again.
  useEffect(() => {
    if (!locked) return
    Keyboard.dismiss()
    const sub = Keyboard.addListener('keyboardWillShow', () => Keyboard.dismiss())
    return () => sub.remove()
  }, [locked])

  return (
    <View style={styles.fill}>
      {/* Hidden from VoiceOver while covered, so it can't read or move into the app behind. */}
      <View style={styles.fill} accessibilityElementsHidden={locked || covered} importantForAccessibility={locked || covered ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {(locked || covered) && (
        <LockLayer key={raised}>
          {/* No fade: a fade is a few frames of the screen showing through. */}
          <LinearGradient colors={[colors.bgDeep, colors.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill}>
            <GlowBackground />
            <View style={styles.center} accessibilityViewIsModal={locked}>
              <Logomark />
              <AppText size="xl" weight="black">Snack n Sweat</AppText>
              {locked && (
                <>
                  <AppText size="sm" color="inkDim" style={styles.blurb}>
                    {failed ? "We couldn't verify it was you. Try again to see your entries." : "Locked. Verify it's you to continue."}
                  </AppText>
                  <View style={styles.action}>
                    <Button label={prompting ? 'Verifying...' : 'Unlock'} loading={prompting} onPress={() => void unlock()} />
                  </View>
                </>
              )}
            </View>
          </LinearGradient>
        </LockLayer>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  blurb: { textAlign: 'center', maxWidth: 260 },
  action: { alignSelf: 'stretch', marginTop: spacing.md },
})
