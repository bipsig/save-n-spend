import { Redirect } from 'expo-router'
import { useSession } from '@/store/session'

// The one place that decides where a launch, a sign-in or a sign-out lands. The wake gate in
// the root layout holds the app until the session is known, so `loading` never shows here.
export default function Index() {
  const status = useSession((s) => s.status)
  const consentCurrent = useSession((s) => s.consentCurrent)
  if (status !== 'authed') return <Redirect href="/welcome" />
  if (!consentCurrent) return <Redirect href="/notice" />
  return <Redirect href="/today" />
}
