import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import GlowBackground from '@/components/shell/GlowBackground'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import PressableScale from '@/components/ui/PressableScale'
import { useFarewell } from '@/lib/account'
import { haptics } from '@/lib/haptics'
import type { IconName } from '@/lib/icons'
import { useTour } from '@/store/tour'
import { colors, radius, spacing, type ChipTint } from '@/theme'

type Slide = { key: string; icon: IconName; tint: ChipTint; title: string; body: string }

const SLIDES: Slide[] = [
  {
    key: 'meal',
    icon: 'meal',
    tint: 'orange',
    title: 'Log a meal in one line',
    body: 'Type what you ate the way you\'d say it. Snack n Sweat splits it into items and estimates each.',
  },
  {
    key: 'move',
    icon: 'workout',
    tint: 'teal',
    title: 'Workouts, weight and water',
    body: 'A workout shows an estimate of what it burned. Weight shows as a trend, water as glasses.',
  },
  {
    key: 'private',
    icon: 'privacy',
    tint: 'violet',
    title: 'Yours, and private',
    body: 'A separate account from Save n Spend. Privacy mode hides every figure, and nothing goes to any other company.',
  },
]
const LAST = SLIDES.length - 1
// A word can't break across lines, so past twice the size the slides' longest words ("Workouts,",
// "company.") are wider than a small phone's slide and get cut. Length is the slide's scroll's job.
// The last slide's lines under the buttons are held too, or on a small phone they leave the slide
// no room.
const SLIDE_MAX_SCALE = 2
// Keeps Skip inside the fixed 44 pt top bar.
const SKIP_MAX_SCALE = 1.6

// Signed out (SNW-59, mockup tour.html), after Save n Spend's welcome tour: swipe slides, Skip,
// then the account buttons on the last slide. Only the first launch on a phone starts on slide 1.
export default function Welcome() {
  const { top, bottom } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const hydrated = useTour((t) => t.hydrated)
  const farewell = useFarewell((f) => f.message)
  // Said once: leaving Welcome clears it.
  useEffect(() => () => useFarewell.setState({ message: null }), [])
  return (
    <LinearGradient colors={[colors.bgDeep, colors.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill}>
      <GlowBackground />
      <View style={[styles.fill, { paddingTop: top, paddingBottom: bottom + spacing.md }]}>
        {hydrated && <Tour width={width} farewell={farewell} />}
      </View>
    </LinearGradient>
  )
}

function Tour({ width, farewell }: { width: number; farewell: string | null }) {
  // Read once: marking the tour seen on this visit doesn't move the slide on screen.
  const [start] = useState(() => (useTour.getState().seen ? LAST : 0))
  const [index, setIndex] = useState(start)
  const pager = useRef<ScrollView>(null)
  const isLast = index === LAST

  useEffect(() => {
    if (isLast) useTour.getState().markSeen()
  }, [isLast])

  // From the offset, so a swipe and a tap can't leave the dots on another slide.
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width)
    if (next !== index && next >= 0 && next <= LAST) {
      setIndex(next)
      haptics.select()
    }
  }
  const goTo = (i: number) => pager.current?.scrollTo({ x: i * width, animated: true })

  return (
    <>
      <View style={styles.topBar}>
        {!isLast && (
          <PressableScale onPress={() => goTo(LAST)} scaleTo={0.95} hitSlop={8} accessibilityRole="button" accessibilityLabel="Skip the tour">
            <View style={styles.skip}>
              <AppText size="sm" weight="semibold" color="inkDim" maxFontSizeMultiplier={SKIP_MAX_SCALE}>Skip</AppText>
            </View>
          </PressableScale>
        )}
      </View>

      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: start * width, y: 0 }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.fill}
      >
        {/* Each slide scrolls on its own, so the largest text sizes read in full; at the usual
            sizes it fits, stays centred and doesn't bounce. */}
        {SLIDES.map((slide) => (
          <ScrollView key={slide.key} style={{ width }} contentContainerStyle={styles.slide} alwaysBounceVertical={false}>
            <Icon name={slide.icon} size={36} containerSize={78} containerRadius={24} container="square" gradient={slide.tint} glow />
            <AppText size="xl" weight="black" style={styles.center} accessibilityRole="header" maxFontSizeMultiplier={SLIDE_MAX_SCALE}>{slide.title}</AppText>
            <AppText color="inkDim" style={styles.body} maxFontSizeMultiplier={SLIDE_MAX_SCALE}>{slide.body}</AppText>
          </ScrollView>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dots} accessible accessibilityLabel={`Page ${index + 1} of ${SLIDES.length}`}>
          {SLIDES.map((slide, i) => <View key={slide.key} style={[styles.dot, i === index && styles.dotActive]} />)}
        </View>
        {isLast ? (
          <>
            {farewell && <AppText size="sm" weight="bold" color="success" style={styles.center} accessibilityLiveRegion="polite" maxFontSizeMultiplier={SLIDE_MAX_SCALE}>{farewell}</AppText>}
            <Button label="Create account" onPress={() => router.push('/sign-up')} />
            <Button label="I have an account" variant="secondary" onPress={() => router.push('/sign-in')} />
            <AppText size="xs" color="inkDim" style={styles.center} maxFontSizeMultiplier={SLIDE_MAX_SCALE}>
              A separate account from Save n Spend ·{' '}
              <AppText size="xs" weight="bold" color="primary" onPress={() => router.push('/privacy-policy')} accessibilityRole="link">Privacy policy</AppText>
            </AppText>
          </>
        ) : (
          <Button label="Next" onPress={() => goTo(index + 1)} />
        )}
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Kept at Skip's height on the last slide too, so the slide doesn't jump when it goes.
  topBar: { height: 44, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 20 },
  skip: { paddingVertical: 6, paddingHorizontal: spacing.sm },
  // Padding on the slide, not the pager: the pager must be exactly one screen wide to page.
  slide: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  center: { textAlign: 'center' },
  body: { textAlign: 'center', lineHeight: 22, maxWidth: 330 },
  footer: { gap: spacing.md, paddingHorizontal: 20 },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: 6, marginBottom: spacing.sm },
  dot: { width: 7, height: 7, borderRadius: radius.full, backgroundColor: colors.line },
  // Wider as well as brighter, so the current dot doesn't rely on colour alone.
  dotActive: { width: 22, backgroundColor: colors.primary },
})
