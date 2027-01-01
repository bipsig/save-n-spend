import { StyleSheet, View, useWindowDimensions } from "react-native";
import { AppText } from "@/components/ui/AppText";
import Icon from "@/components/ui/Icon";
import PressableScale from "@/components/ui/PressableScale";
import { stacksAction } from "@/lib/screenStates";
import type { IconName } from "@/lib/icons";
import type { ColorToken } from "@/theme";
import { spacing, colors } from "@/theme";

type Props = {
  icon: IconName;
  color: ColorToken;
  label: string;
  /** One line of context — a balance, a type, a count. */
  sub?: string;
  /** Tapping the row body edits; the trailing button is the only way to delete. */
  onEdit: () => void;
  onDelete: () => void;
  /** Suppress the top hairline: rows are separated inside one card, never by margins. */
  first?: boolean;
  /**
   * A sub-category, drawn one step in behind a rail. Indentation rather than a word:
   * the relationship is to the row above, and a row that says "sub-category" in text
   * still leaves the reader hunting for which parent it belongs to.
   */
  nested?: boolean;
  /**
   * Swaps edit and delete for a drag grip. A mode rather than a grip on every row all the
   * time: reordering is something the user does once and then never again for months, and
   * a row that can be dragged is a row that can't be scrolled past.
   */
  reordering?: boolean;
  /** This row is the one being held. Lifts it off the card so the gap it left is readable. */
  dragging?: boolean;
};

// Held at 2x; from AX1 the name and its line wrap instead of ending in "…" ("Groc…" at AX5),
// and the pencil goes (the whole row still edits) and the indent halves, so a nested
// "Restaurants" or "Subscriptions" fits on its line.
const ROW_MAX_SCALE = 2;

// A row on Manage categories / Manage accounts. The whole row edits; delete is a
// separate, smaller target at the end — so the destructive action can't be hit by
// a tap aimed at opening the editor.
const ManageRow = ({
  icon,
  color,
  label,
  sub,
  onEdit,
  onDelete,
  first = false,
  nested = false,
  reordering = false,
  dragging = false,
}: Props) => {
  const large = stacksAction(useWindowDimensions().fontScale);
  const lines = large ? undefined : 1;
  return (
  <View
    style={[
      styles.row,
      !first && styles.divider,
      nested && styles.rowNested,
      nested && large && styles.rowNestedLarge,
      dragging && styles.rowHeld,
    ]}
  >
    {/* Shallower than the default, like SettingsRow: a full-width row travels a long
        way at 0.97, and the gap it opens beside the card's edge reads as a glitch. */}
    <PressableScale
      onPress={reordering ? undefined : onEdit}
      disabled={reordering}
      scaleTo={0.985}
      style={styles.body}
      accessibilityLabel={sub ? `${label}, ${sub}` : label}
      accessibilityHint={reordering ? "Drag to move" : "Edits it"}
    >
      <Icon
        name={icon}
        size={nested ? 15 : 17}
        containerSize={nested ? 29 : 34}
        containerRadius={nested ? 9 : 11}
        container="square"
        gradient={color}
      />
      <View style={styles.text}>
        {/* Semibold, not bold: the weight difference is the second cue after the
            indent, so a group reads as one heading with items under it. */}
        <AppText size="sm" weight={nested ? "semibold" : "bold"} numberOfLines={lines} maxFontSizeMultiplier={ROW_MAX_SCALE}>
          {label}
        </AppText>
        {sub && (
          <AppText size="xs" color="inkDim" numberOfLines={lines} maxFontSizeMultiplier={ROW_MAX_SCALE}>
            {sub}
          </AppText>
        )}
      </View>
      {!reordering && !large && <Icon name="edit" size={17} color="inkDim" />}
    </PressableScale>

    {reordering ? (
      /* Not a button — the whole row is the target, and the grip is only there to say so. */
      <View style={styles.grip}>
        <Icon name="dragHandle" size={20} color={dragging ? "primary" : "gray500"} />
      </View>
    ) : (
      /* Deeper: a bare glyph has no surface to shrink, so it needs the extra travel to
         register as a press at all. */
      <PressableScale
        onPress={onDelete}
        scaleTo={0.88}
        hitSlop={8}
        accessibilityLabel={`Delete ${label}`}
        style={styles.delete}
      >
        <Icon name="delete" size={18} color="danger" />
      </PressableScale>
    )}
  </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  // spec: rows inside one glass card, separated by hairlines
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.surface2,
  },
  // The indent plus a rail that runs the height of the row, so a run of children
  // reads as one continuous line hanging off the parent rather than as stray inset
  // rows. Brighter than the divider on purpose — it has to survive being crossed by
  // one every row.
  rowNested: {
    paddingLeft: 30,
    borderLeftWidth: 1,
    borderLeftColor: colors.glassBorder,
    marginLeft: 24,
  },
  rowNestedLarge: {
    paddingLeft: 14,
    marginLeft: 12,
  },
  body: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 13,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  delete: {
    paddingLeft: spacing.lg,
    paddingVertical: 13,
  },
  // Same vertical padding as the delete button, so the row doesn't change height when the
  // mode flips.
  grip: {
    paddingLeft: spacing.lg,
    paddingVertical: 13,
  },
  // Opaque, because the row is over its own neighbours while it is up.
  rowHeld: {
    backgroundColor: colors.rowLifted,
    borderRadius: 14,
    borderTopWidth: 0,
  },
});

export default ManageRow;
