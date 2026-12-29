import { StyleSheet, View } from 'react-native'
import Card from '@/components/data/Card'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Icon from '@/components/ui/Icon'
import { HELP_ITEMS } from '@/lib/help'
import { mailUs } from '@/lib/mail'
import { spacing } from '@/theme'

// More > Help: one card per question, each answer the rule the code follows (lib/help.ts).
// Report a problem joins the footer with SNW-49.
export default function Help() {
  return (
    <ScreenScaffold title="Help" back peek={false}>
      {HELP_ITEMS.map((item) => (
        <Card key={item.question} style={styles.card} accessible accessibilityLabel={`${item.question} ${item.answer}`}>
          <Icon name={item.icon} size={17} container="square" containerSize={34} containerRadius={11} gradient={item.tint} />
          <View style={styles.text}>
            <AppText size="sm" weight="bold" accessibilityRole="header">{item.question}</AppText>
            <AppText size="xs" color="inkDim" style={styles.answer}>{item.answer}</AppText>
          </View>
        </Card>
      ))}
      <Card style={styles.footer}>
        <AppText size="sm" weight="bold">Still stuck?</AppText>
        <AppText size="xs" color="inkDim">Tell us what happened, and we&apos;ll reply by email.</AppText>
        <Button label="Email us" icon="mail" variant="secondary" size="sm" onPress={() => void mailUs('Snack n Sweat help')} />
      </Card>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  text: { flex: 1, gap: 6 },
  answer: { lineHeight: 18 },
  footer: { gap: spacing.sm },
})
