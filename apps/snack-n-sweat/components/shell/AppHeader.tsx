import { StyleSheet, View } from "react-native"
import Avatar from "../ui/Avatar"
import { AppText } from "../ui/AppText"
import Icon from "../ui/Icon"
import PressableScale from "../ui/PressableScale"
import PeekButton from "./PeekButton"
import { useGreeting } from "@/lib/greeting"
import { colors, radius, spacing } from "@/theme"

// "Streak" means 3+ consecutive logged days, as in Save n Spend.
const STREAK_MIN_DAYS = 3;

type Props = {
  name: string,
  /** Overrides the derived greeting. */
  greeting?: string
  initials?: string
  /** The bell. Snack n Sweat has no alerts screen yet, so without a handler there is no bell
   *  (Save n Spend draws a disabled one). */
  onBellPress?: () => void
  /** The bell's dot. Save n Spend reads its notifications store. */
  unread?: number
  /** Consecutive days logged. Omit, or pass under 3, to show nothing. */
  streakDays?: number
}

// The home tab's header: avatar, the greeting in the title slot with the name under it, then the
// streak, the eye and the bell. Both lines are one line, ellipsised, so a long name can't push
// the buttons around.
const AppHeader = ({ name, greeting, initials, onBellPress, unread = 0, streakDays }: Props) => {
  // The hook, not a value computed at mount: it re-derives when the time of day rolls over.
  const derived = useGreeting();
  const label = greeting ?? derived;

  const displayInitials =
    initials ||
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() ?? "")
      .join("") ||
    "?";

  return (
    <View style={styles.container}>
      <View style={styles.leftContainer}>
        <Avatar initials={displayInitials} size="md" gradient />
        <View style={styles.who}>
          <AppText weight="black" size="md" numberOfLines={1}>
            {label}
          </AppText>
          <AppText size="sm" weight="semibold" color="inkDim" numberOfLines={1}>
            {name}
          </AppText>
        </View>
      </View>

      <View style={styles.actions}>
        {streakDays !== undefined && streakDays >= STREAK_MIN_DAYS && (
          <View style={styles.streak} accessibilityLabel={`${streakDays} day streak`}>
            <Icon name="streak" size={13} color="warning" />
            <AppText size="xs" weight="black" color="warning">{streakDays}</AppText>
          </View>
        )}
        <PeekButton />
        {onBellPress && (
          <PressableScale
            onPress={onBellPress}
            scaleTo={0.9}
            style={styles.bell}
            accessibilityLabel={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
          >
            <Icon name="bell" size={20} containerSize={44} color="ink" container="circle" containerColor="glass" />
            {unread > 0 && <View style={styles.dot} />}
          </PressableScale>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // Takes the row's slack, so the two lines ellipsise instead of shoving the actions.
  leftContainer: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  who: { flex: 1, minWidth: 0, gap: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  streak: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    height: 30,
    borderRadius: radius.full,
    backgroundColor: colors.warningSoft,
  },
  bell: { position: "relative" },
  dot: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.danger,
    shadowColor: colors.danger,
    shadowOpacity: 0.9,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
})

export default AppHeader;
