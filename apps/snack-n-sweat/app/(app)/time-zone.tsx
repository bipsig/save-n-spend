import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Screen from '@/components/shell/Screen'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import { setTimeZone } from '@/lib/account'
import { phoneZone } from '@/lib/signUp'
import { allZones, cityOf, offsetLabel, searchZones, todaysName } from '@/lib/zones'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'
import { spacing, useColors } from '@/theme'

/** Enough to scroll; a search narrows the rest. */
const MAX_LISTED = 60

// Settings > Account > Time zone (design 2.8): the zone every "today" and every meal's day is
// cut in. The phone's own zone is offered first; the rest is a search.
export default function TimeZone() {
  const c = useColors()
  const current = useSession((s) => s.user?.timeZone ?? 'Asia/Kolkata')
  const paused = useConnectivity((s) => s.paused)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const zones = useMemo(allZones, [])
  const shown = useMemo(() => searchZones(query, zones), [query, zones])
  const phone = todaysName(phoneZone())

  const pick = async (zone: string) => {
    if (zone === current) return router.back()
    setBusy(zone)
    try {
      await setTimeZone(zone)
      toast.success(`Time zone set to ${cityOf(zone)}`)
      router.back()
    }
    catch (err) {
      toast.fromError(err, "Couldn't change the time zone. Try again")
      setBusy(null)
    }
  }

  const listed = shown.slice(0, MAX_LISTED)
  return (
    <Screen title="Time zone" back>
      <AppText size="xs" color="gray700">Today, your meals' days and the week's workouts are worked out in this zone. Entries already made keep their day.</AppText>
      {phone !== current && (
        <Button label={`Use this iPhone's zone · ${cityOf(phone)}`} variant="secondary" size="sm" disabled={paused || busy !== null} loading={busy === phone} onPress={() => void pick(phone)} />
      )}
      <Input placeholder="Search a city or region" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search time zones" />
      <View>
        {listed.length === 0 && <AppText size="sm" color="gray700">No zone matches that.</AppText>}
        {listed.map((item) => (
          <Pressable
            key={item}
            onPress={() => void pick(item)}
            disabled={paused || busy !== null}
            accessibilityRole="button"
            accessibilityLabel={offsetLabel(item) ? `${item}, ${offsetLabel(item)}` : item}
            accessibilityState={{ selected: item === current }}
            style={({ pressed }) => [styles.row, { borderBottomColor: c.lineSoft }, pressed && { opacity: 0.7 }]}
          >
            <View style={styles.flex}>
              <AppText size="sm" weight={item === current ? 'black' : 'semibold'} color={item === current ? 'primary' : 'ink'}>{item}</AppText>
              {!!offsetLabel(item) && <AppText size="xs" color="inkDim">{offsetLabel(item)}</AppText>}
            </View>
            {item === current && <Icon name="check" size={20} color="primary" />}
          </Pressable>
        ))}
        {shown.length > listed.length && <AppText size="xs" color="inkDim" style={styles.more}>{shown.length - listed.length} more. Type to narrow the list.</AppText>}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, borderBottomWidth: 1, gap: spacing.md },
  more: { paddingTop: spacing.md },
})
