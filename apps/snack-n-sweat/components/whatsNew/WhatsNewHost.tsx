import { useEffect, useState } from 'react'
import { useSegments } from 'expo-router'
import type { Release } from '@/data/releaseNotes'
import { useAppLock } from '@/components/shell/AppLockGate'
import { showsSheet } from '@/lib/whatsNewGate'
import { useSession } from '@/store/session'
import { useWake } from '@/store/wake'
import { useWhatsNewState } from '@/store/whatsNew'
import WhatsNewSheet from './WhatsNewSheet'

type Shown = { release: Release; alsoNew: Release[]; lastSeen: string | null }

// Mounted once, in the root layout. Holds the post-update sheet back until the user is on the
// tabs with nothing in the way, then shows it once; marking it seen makes `sheet` null.
export default function WhatsNewHost() {
  const { sheet, lastSeen } = useWhatsNewState()
  const status = useSession((s) => s.status)
  const consentCurrent = useSession((s) => s.consentCurrent)
  const awake = useWake((s) => s.phase === 'awake')
  const segments = useSegments() as string[]
  const locked = useAppLock((s) => s.locked)

  const show = showsSheet({
    hasSheet: sheet !== null,
    signedIn: status === 'authed',
    consentCurrent,
    awake,
    onTabs: segments[0] === '(app)' && segments[1] === '(tabs)',
    unlocked: locked === false,
  })

  // A copy, so the sheet keeps its content while it slides away after markSeen clears `sheet`.
  const [shown, setShown] = useState<Shown | null>(null)
  useEffect(() => {
    if (show && sheet && !shown) setShown({ ...sheet, lastSeen })
  }, [show, sheet, shown, lastSeen])

  if (!shown) return null
  return <WhatsNewSheet {...shown} onDismiss={() => setShown(null)} />
}
