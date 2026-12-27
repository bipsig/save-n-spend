import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { AppText } from '@/components/ui/AppText'
import Icon from '@/components/ui/Icon'
import { spacing, useColors } from '@/theme'

type Props = {
  title?: string
  /** Shows the back button. */
  back?: boolean
  children: React.ReactNode
  /** Pinned under the scroll, above the keyboard: the screen's CTA. */
  footer?: React.ReactNode
}

// One header and scroll for every full screen, so no screen builds its own.
export default function Screen({ title, back = false, children, footer }: Props) {
  const c = useColors()
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }]} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {(title || back) && (
          <View style={styles.header}>
            {back && (
              <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={[styles.back, { backgroundColor: c.surface2 }]}>
                <Icon name="back" size={24} />
              </Pressable>
            )}
            {title && <AppText size="lg" weight="black" accessibilityRole="header" numberOfLines={1} style={styles.flex}>{title}</AppText>}
          </View>
        )}
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer && <View style={styles.footer}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, minHeight: 52 },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg },
  footer: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
})
