import Icon from "../ui/Icon"
import PressableScale from "../ui/PressableScale"
import { haptics } from "@/lib/haptics"
import { useSettings } from "@/store/settings"

// The always-there half of the peek gesture: a tap shows the figures for a moment, a second
// tap puts the mask back. Absent with privacy mode off, so ScreenHeader can draw it on every
// screen. The glyph shows what a tap does: an open eye while figures are hidden.
//
// Privacy mode itself is switched in More, as in Save n Spend; Snack n Sweat's TabHeader eye
// toggled the mode instead, until the screens move onto ScreenHeader.
const PeekButton = () => {
  const privacyMode = useSettings((s) => s.privacyMode)
  const peeking = useSettings((s) => s.peeking)
  const peek = useSettings((s) => s.peek)
  const hide = useSettings((s) => s.hide)

  if (!privacyMode) return null

  return (
    <PressableScale
      onPress={() => {
        haptics.toggle()
        if (peeking) hide()
        else peek()
      }}
      scaleTo={0.9}
      haptic={false}
      accessibilityRole="button"
      accessibilityLabel={peeking ? "Hide figures" : "Show figures"}
    >
      <Icon name={peeking ? "eyeOff" : "eye"} size={20} containerSize={44} color="ink" container="circle" containerColor="glass" />
    </PressableScale>
  )
}

export default PeekButton;
