import { StyleSheet } from 'react-native'
import Card from '@/components/data/Card'
import WeekRow from '@/components/review/WeekRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import { dayMonth, mondayOf, todayIn } from '@/lib/days'
import { pastWeeks } from '@/lib/weekReview'
import { useSession } from '@/store/session'
import { spacing } from '@/theme'

// All weeks (SNW-66, decision W5): every closed week back to the account's first, up to 52.
// Dates only; each week is read when it's opened.
export default function WeekReviews() {
  const user = useSession((s) => s.user)
  const timeZone = user?.timeZone ?? 'Asia/Kolkata'
  const today = todayIn(timeZone)
  const sinceDay = user ? todayIn(timeZone, new Date(user.since)) : today
  const weeks = pastWeeks(today, sinceDay)
  return (
    <ScreenScaffold title="All weeks" subtitle={`Since ${dayMonth(mondayOf(sinceDay))}`} back peek={false}>
      {weeks.length === 0 ? (
        <AppText size="sm" color="inkDim" style={styles.empty}>Your first week shows here once it's over.</AppText>
      ) : (
        <Card padded={false}>
          {weeks.map((start, i) => <WeekRow key={start} start={start} today={today} first={i === 0} />)}
        </Card>
      )}
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: spacing.xs },
})
