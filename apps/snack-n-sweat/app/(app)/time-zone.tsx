import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import Input from '@/components/ui/Input'
import PressableScale from '@/components/ui/PressableScale'
import { setTimeZone } from '@/lib/account'
import { phoneZone } from '@/lib/signUp'
import { allZones, cityOf, offsetLabel, searchZones, todaysName } from '@/lib/zones'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { toast } from '@/store/toast'
import { colors, spacing } from '@/theme'

/** Enough to scroll; a search narrows the rest. */
const MAX_LISTED = 60

// Settings > Account > Time zone (design 2.8): the zone every "today" and every meal's day is
// cut in. The phone's own zone is offered first; the rest is a search.
export default function TimeZone() {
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
    <ScreenScaffold title="Time zone" back peek={false}>
      <AppText size="xs" color="inkDim">Today, your meals' days and the week's workouts are worked out in this zone. Entries already made keep their day.</AppText>
      {phone !== current && (
        <Button label={`Use this iPhone's zone · ${cityOf(phone)}`} variant="secondary" size="sm" disabled={paused || busy !== null} loading={busy === phone} onPress={() => void pick(phone)} />
      )}
      <Input placeholder="Search a city or region" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search time zones" leftSlot={<Icon name="search" size={20} color="inkDim" />} />
      {listed.length === 0 && <AppText size="sm" color="inkDim">No zone matches that.</AppText>}
      {listed.length > 0 && (
        <Card padded={false} style={styles.group}>
          {listed.map((item, i) => (
            <PressableScale
              key={item}
              onPress={() => void pick(item)}
              scaleTo={0.985}
              disabled={paused || busy !== null}
              accessibilityRole="button"
              accessibilityLabel={offsetLabel(item) ? `${item}, ${offsetLabel(item)}` : item}
              accessibilityState={{ selected: item === current }}
              style={[styles.row, i > 0 && styles.divider]}
            >
              <View style={styles.flex}>
                <AppText size="sm" weight={item === current ? 'black' : 'semibold'} color={item === current ? 'primary' : 'ink'}>{item}</AppText>
                {!!offsetLabel(item) && <AppText size="xs" color="inkDim">{offsetLabel(item)}</AppText>}
              </View>
              {item === current && <Icon name="check" size={20} color="primary" />}
            </PressableScale>
          ))}
        </Card>
      )}
      {shown.length > listed.length && <AppText size="xs" color="inkDim" style={styles.more}>{shown.length - listed.length} more. Type to narrow the list.</AppText>}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: spacing.md, paddingHorizontal: 16, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.surface2 },
  more: { paddingHorizontal: 2 },
})
