import { StyleSheet, View, useWindowDimensions } from "react-native"
import { router } from "expo-router"
import { LinearGradient } from "expo-linear-gradient"
import PressableScale from "../ui/PressableScale"
import { useAccountById } from "@/lib/accounts"
import { useCategoryById } from "@/lib/categories"
import type { ITransaction } from "@save-n-spend/types"
import type { IconName } from "@/lib/icons"
import type { ColorToken } from "@/theme"
import { holdingLook } from "@/lib/investments"
import { useTripName } from "@/store/tripNames"
import { spacing, colors, withAlpha, tripsColor } from "@/theme"
import { formatTxnDate } from "@/lib/date"
import { formatCalendar } from "@/lib/format/date"
import { count } from "@/lib/format/count"
import formatMoney, { usePrivacyMask } from "@/lib/money"
import Icon from "../ui/Icon"
import CategoryName from "../ui/CategoryName"
import { ArchivedChip } from "../ui/ArchivedMark"
import { AppText } from "../ui/AppText"
import Card from "../data/Card"
import Money from "../ui/Money"
import { stacksAction } from "@/lib/screenStates"

type Props = {
  transaction: ITransaction,
  onPress?: () => void,
  /** Queued on this phone, not yet on the server — see store/outbox.ts. */
  pending?: boolean,
  /** The server rejected the queued replay — a real problem, not merely unsynced. */
  failed?: boolean,
}

// One icon + label pair on the meta row (date / location / receipt). `shrink` is for
// location alone — the one field of unpredictable length, so it's the one that gives
// way when the row is tight rather than the row wrapping to a second line.
// Row text holds at 2x: past it a title broke inside the word ("Groceri / es") beside the chip.
const ROW_MAX_SCALE = 2

const MetaItem = ({
  icon,
  label,
  color = "inkDim",
  shrink = false,
}: {
  icon: IconName
  label: string
  color?: ColorToken
  shrink?: boolean
}) => (
  <View style={[styles.metaItem, shrink && styles.metaItemShrink]}>
    <Icon name={icon} size={14} color={color} />
    <AppText
      size="xs"
      color={color}
      weight={color === "primary" ? "bold" : "regular"}
      numberOfLines={1}
      maxFontSizeMultiplier={ROW_MAX_SCALE}
      style={shrink ? styles.metaTextShrink : undefined}
    >
      {label}
    </AppText>
  </View>
)

// Spec .rowcard: gradient category chip · name 15/700 · sub 12 dim ·
// tiny meta row · signed amount 15/800 colored by type. Flat glass, no shadow.
// A closed trip's one row (`kind: "trip"`): its emoji, name, the Trips category, the close day
// and your whole share. It has no account, and a tap opens the trip page, the only place its
// expenses show.
const TripEntryRow = ({ transaction }: { transaction: ITransaction }) => {
  usePrivacyMask() // subscribe: the accessibility label reads formatMoney() directly
  const large = stacksAction(useWindowDimensions().fontScale)
  const amount = <Money value={-transaction.amount} sign="always" size="md" weight="black" color="danger" numberOfLines={large ? 1 : undefined} adjustsFontSizeToFit={large} maxFontSizeMultiplier={ROW_MAX_SCALE} />
  const day = transaction.closedOn ? formatCalendar(transaction.closedOn) : formatTxnDate(transaction.occurredAt)
  const inside = transaction.insideMatches ? `Matches ${count(transaction.insideMatches, "expense")} inside` : null
  const label = `${transaction.title}, trip, Trips, closed ${day}${inside ? `, ${inside.toLowerCase()}` : ""}. Minus ${formatMoney(transaction.amount)}, your share.`
  return (
    <PressableScale
      onPress={() => transaction.tripId && router.push({ pathname: "/trip-detail", params: { id: transaction.tripId } })}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the trip"
    >
      <Card style={[styles.card, styles.tripCard]}>
        <LinearGradient colors={[colors.tealLight, tripsColor]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tripEmoji}>
          <AppText size="lg">{transaction.emoji ?? "🧳"}</AppText>
        </LinearGradient>
        <View style={styles.details}>
          <View style={styles.titleRow}>
            <AppText size="md" weight="bold" numberOfLines={1} style={styles.shrink} maxFontSizeMultiplier={ROW_MAX_SCALE}>{transaction.title}</AppText>
            <View style={styles.tripBadge}><AppText size="xs" weight="black" color="ink" maxFontSizeMultiplier={ROW_MAX_SCALE}>TRIP</AppText></View>
          </View>
          <AppText size="sm" color="inkDim" maxFontSizeMultiplier={ROW_MAX_SCALE}>Trips · closed · your share</AppText>
          <View style={styles.metaRow}>
            <MetaItem icon="date" label={day} />
          </View>
          {/* Its own line, free to wrap: beside the date and the amount column it cut to "Matche…". */}
          {inside && (
            <View style={styles.metaRow}>
              <View style={[styles.metaItem, styles.metaItemShrink]}>
                <Icon name="search" size={14} color="inkDim" />
                <AppText size="xs" color="inkDim" style={styles.metaTextShrink} maxFontSizeMultiplier={ROW_MAX_SCALE}>{inside}</AppText>
              </View>
            </View>
          )}
          {large && amount}
        </View>
        {!large && amount}
      </Card>
    </PressableScale>
  )
}

const TransactionRow = (props: Props) =>
  props.transaction.kind === "trip" ? <TripEntryRow transaction={props.transaction} /> : <EverydayRow {...props} />

const EverydayRow = ({ transaction, onPress, pending = false, failed = false }: Props) => {
  const category = useCategoryById(transaction.category)
  const trip = useTripName(transaction.tripId)
  const isIncome = transaction.type === "income"
  usePrivacyMask(); // subscribe: the accessibility label below reads formatMoney() directly
  // From AX1 the amount goes under the details: beside them it ran off the card.
  const large = stacksAction(useWindowDimensions().fontScale)

  // A transfer carries no title and no category (see add-transaction), so the ordinary
  // row rendered it as a blank name over "Uncategorised" with a red minus — three
  // statements that were all wrong. Its two accounts are the whole of what it says.
  const isTransfer = transaction.type === "transfer"
  const from = useAccountById(transaction.account)
  const to = useAccountById(transaction.toAccount)

  // A transfer INTO an investment account is a contribution; OUT of one is a redemption.
  // Same underlying money move, but it reads as investing, not a plain account transfer.
  const toInvestment = isTransfer && to?.type === "investment"
  const fromInvestment = isTransfer && from?.type === "investment"
  const isInvestment = toInvestment || fromInvestment
  const moveLabel = toInvestment ? "Invested" : fromInvestment ? "Redeemed" : "Transfer"
  // The holding's own look, so each contribution reads as *that* holding at a glance.
  const look = holdingLook(toInvestment ? to : fromInvestment ? from : null)

  const description = isTransfer
    ? `${moveLabel}, ${from?.name ?? "an account"} to ${to?.name ?? "an account"}`
    : `${transaction.title}, ${category?.name ?? "uncategorised"}${category?.isArchived ? ", archived" : ""}`;
  const statusNote = failed ? ", couldn't sync" : pending ? ", pending sync" : "";
  const amountNote = isTransfer
    ? formatMoney(transaction.amount)
    : `${isIncome ? "plus" : "minus"} ${formatMoney(transaction.amount)}`;
  const label = `${description}, ${formatTxnDate(transaction.occurredAt)}${statusNote}. ${amountNote}.`;
  // The amount is stored positive and the type supplies the sign. A transfer gets
  // neither sign nor colour — nothing was earned or spent, and the totals above
  // don't count it. While privacy mode is masking, this is also the row's peek
  // target — one tap reveals every amount in the app, and from then on taps here
  // open the detail sheet like anywhere else on the row.
  const amount = (
    <Money
      value={isTransfer || isIncome ? transaction.amount : -transaction.amount}
      sign={isTransfer ? "none" : "always"}
      size="md"
      weight="black"
      color={isTransfer ? "inkDim" : isIncome ? "success" : "danger"}
      numberOfLines={large ? 1 : undefined}
      adjustsFontSizeToFit={large}
      maxFontSizeMultiplier={ROW_MAX_SCALE}
    />
  )

  return (
    // `disabled` when there's no handler, so a row that leads nowhere doesn't dip or
    // buzz and promise a detail sheet that isn't coming.
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.98}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? label : undefined}
      accessibilityHint={onPress ? "Opens more detail" : undefined}
    >
      <Card style={styles.card}>
        <ArchivedChip archived={!isTransfer && !!category?.isArchived} chipSize={44}>
          <Icon
            name={isInvestment ? look.icon : isTransfer ? "transfer" : ((category?.icon ?? "more") as IconName)}
            container="square"
            // An investment wears its holding's colour; a plain transfer is teal, neither the
            // green of money in nor the red of money out.
            gradient={isInvestment ? look.tint : isTransfer ? "teal" : ((category?.color ?? "accent") as ColorToken)}
            size={22}
            containerSize={44}
          />
        </ArchivedChip>

        <View style={styles.details}>
          <AppText size="md" weight="bold" maxFontSizeMultiplier={ROW_MAX_SCALE}>
            {isTransfer ? moveLabel : transaction.title}
          </AppText>
          {isTransfer ? (
            <AppText size="sm" color="inkDim" maxFontSizeMultiplier={ROW_MAX_SCALE}>
              {`${from?.name ?? "Account"} → ${to?.name ?? "Account"}`}
            </AppText>
          ) : (
            // Not the bare name: a row reading "Groceries" gives no hint that its spend
            // also lands in "Food & Dining", and two rows under different parents can
            // otherwise look like the same category.
            <CategoryName categoryId={transaction.category} size="sm" weight="regular" color="inkDim" maxFontSizeMultiplier={ROW_MAX_SCALE} />
          )}
          {/* From AX1 the line wraps: at AX5 "Pending" beside the date ran off the card as "Pen". */}
          <View style={[styles.metaRow, large && styles.metaRowWrap]}>
            <MetaItem icon="date" label={formatTxnDate(transaction.occurredAt)} />
            {transaction.location && (
              <MetaItem icon="location" label={transaction.location} shrink />
            )}
            {transaction.receiptUrl && (
              <MetaItem icon="receipt" label="Receipt" color="primary" />
            )}
            {/* Set on both the expense (the user's share) and its sibling transfers, so
                a split reads as one event wherever a piece of it shows up in Activity. */}
            {transaction.splitGroupId && (
              <MetaItem icon="person" label="Split" />
            )}
            {/* 2.9.0: a returned purchase, next to its refund in the same list. */}
            {transaction.returnedOn && (
              <MetaItem icon="check" label="Returned" color="success" />
            )}
            {/* Which trip — a trip's share and its settle-ups otherwise read as ordinary rows. */}
            {trip && (
              <View style={styles.tripTag}>
                <MetaItem icon="flight" label={trip.name} shrink />
              </View>
            )}
            {/* Same shape as the Split/Receipt chips above — a synthetic row from the
                outbox is otherwise indistinguishable from a synced one. */}
            {failed ? (
              <MetaItem icon="cloudOff" label="Couldn't sync — tap to fix" color="danger" shrink={large} />
            ) : pending ? (
              <MetaItem icon="cloudSync" label="Pending" shrink={large} />
            ) : null}
          </View>
          {/* A note earns its own line rather than a spot in the meta row — unlike a
              location or "Receipt", there's no fixed length to budget space for. */}
          {!!transaction.note && (
            <AppText size="xs" color="inkDim" numberOfLines={1} style={styles.note} maxFontSizeMultiplier={ROW_MAX_SCALE}>
              {transaction.note}
            </AppText>
          )}
          {large && amount}
        </View>

        {!large && amount}
      </Card>
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14, // spec .rowcard .top gap × device scale
  },
  details: {
    flex: 1,
    gap: 3,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    // No wrap: on a narrower device a long location used to push this onto a second
    // line, growing the card. Location alone shrinks (see metaItemShrink) so the row
    // always settles on one line instead.
    gap: 12,
    marginTop: spacing.xs,
  },
  metaRowWrap: {
    flexWrap: "wrap",
    rowGap: 2,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  metaItemShrink: {
    flexShrink: 1,
    minWidth: 0,
  },
  metaTextShrink: {
    flexShrink: 1,
  },
  note: {
    marginTop: 1,
  },
  // Held to its own width rather than shrinking with the row, which squeezed a short name
  // like "Goa" to "G…" beside a long date; a long name truncates within it instead.
  tripTag: {
    flexShrink: 0,
    maxWidth: 110,
  },
  tripCard: {
    borderColor: withAlpha(colors.teal, 0.40),
    backgroundColor: withAlpha(colors.teal, 0.10),
  },
  tripEmoji: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  shrink: {
    flexShrink: 1,
  },
  tripBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: withAlpha(colors.teal, 0.22),
  },
})

export default TransactionRow;
