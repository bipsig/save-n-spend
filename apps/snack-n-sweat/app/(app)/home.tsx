import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import { signOut } from '@/lib/account'
import { useSession } from '@/store/session'

// Where a signed-in launch lands until the tabs and Today arrive (SNW-16).
export default function Home() {
  const user = useSession((s) => s.user)
  return (
    <Screen title="Snack n Sweat">
      <AppText size="sm" color="gray700">Signed in{user?.name ? ` as ${user.name}` : ''}.</AppText>
      <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
    </Screen>
  )
}
