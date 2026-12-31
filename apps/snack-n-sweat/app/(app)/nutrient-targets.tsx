import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Card from '@/components/data/Card'
import NutrientRow from '@/components/nutrients/NutrientRow'
import ScreenScaffold from '@/components/shell/ScreenScaffold'
import StatusStrip from '@/components/shell/StatusStrip'
import AppSheet from '@/components/sheets/AppSheet'
import SheetFooter from '@/components/sheets/SheetFooter'
import { usePresented } from '@/components/sheets/usePresented'
import { AppText } from '@/components/ui/AppText'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import SectionHeader from '@/components/ui/SectionHeader'
import SegmentedControl from '@/components/ui/SegmentedControl'
import type { MeReply, NutrientKey, TargetKind } from '@snack-n-sweat/types'
import { messageOf } from '@/lib/api/error'
import { HIDDEN_LABEL, usePrivacyMask } from '@/lib/format/health'
import { NUTRIENT, SECTIONS } from '@/lib/nutrients/list'
import {
  amountText, KIND_WORD, kindLine, kindOf, parseTarget, serverHasKinds, TARGETS_INTRO, targetLabel, targetsOf, targetText, withKind, withTarget,
} from '@/lib/nutrients/targets'
import { stacks } from '@/lib/nutrients/view'
import { useApiQuery } from '@/lib/query/useApiQuery'
import { saveNutrientTargets } from '@/lib/saveNutrientTargets'
import { useConnectivity } from '@/store/connectivity'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { toast } from '@/store/toast'
import { spacing } from '@/theme'

const UNIT_WORD = { g: 'grams', mg: 'milligrams', 'µg': 'micrograms' } as const

// Goals > Nutrient targets (SNW-67 design 6, 9.4, mockup targets.html): every tracked nutrient,
// "No target" until the person types a number. No placeholder values, no ranges. A row opens a
// sheet with one number field; Remove target goes back to "No target". Privacy mode masks the
// numbers and a tap peeks first, as Goals does.
export default function NutrientTargets() {
  const masked = usePrivacyMask()
  const paused = useConnectivity((s) => s.paused)
  const stacked = stacks(useWindowDimensions().fontScale)
  const saved = useSession((s) => s.user?.nutrientTargets)
  const savedKinds = useSession((s) => s.user?.nutrientTargetKinds)
  const { data, fromCache } = useApiQuery<MeReply>('/me')
  const targets = targetsOf(data?.user.nutrientTargets ?? saved)
  // SNW-113 4.5: the Reach | Limit control only for a server whose /me carries kinds.
  const kinds = (data ? data.user.nutrientTargetKinds : savedKinds) ?? {}
  const hasKinds = data ? serverHasKinds(data.user) : savedKinds !== undefined
  const [editing, setEditing] = useState<NutrientKey | null>(null)
  const [kind, setKind] = useState<TargetKind>('reach')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = (key: NutrientKey) => {
    if (masked) return useSettings.getState().peek()
    if (paused) return
    const v = targets[key]
    setText(v === undefined ? '' : amountText(v))
    setKind(kindOf(key, kinds))
    setError(null)
    setEditing(key)
  }

  const save = async (value: number | null) => {
    if (!editing) return
    setBusy(true)
    setError(null)
    try {
      await saveNutrientTargets(withTarget(targets, editing, value), withKind(kinds, editing, value === null ? null : kind), hasKinds)
      toast.success(value === null ? `${NUTRIENT[editing].name} target removed` : 'Target saved')
      setEditing(null)
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  // A server message (the typo ceiling) stays until the number changes.
  useEffect(() => setError(null), [text])

  const sheet = usePresented(editing !== null)
  // The nutrient stays drawn while the sheet slides away after a save.
  const last = useRef<NutrientKey | null>(null)
  if (editing) last.current = editing
  const key = editing ?? last.current
  const info = key ? NUTRIENT[key] : null
  const parsed = key ? parseTarget(text, key) : null
  const current = key ? targets[key] : undefined
  const problem = parsed && !parsed.ok ? parsed.problem : error
  // Flipping the kind alone is a change worth saving.
  const unchanged = !!parsed?.ok && (parsed.value ?? undefined) === current && (!hasKinds || !key || kind === kindOf(key, kinds))

  return (
    <ScreenScaffold title="Nutrient targets" back strip={<StatusStrip fromCache={fromCache} />}>
      <AppText size="sm" color="inkDim">{hasKinds ? TARGETS_INTRO : "Set a daily number for any nutrient you want to follow. Snack n Sweat doesn't suggest amounts."}</AppText>
      {SECTIONS.map((section) => (
        <View key={section.title} style={styles.section}>
          <SectionHeader label={section.title} />
          <Card padded={false}>
            {section.keys.map((k, i) => {
              const value = targetText(targets, k, masked)
              const set = targets[k] !== undefined
              return (
                <NutrientRow
                  key={k}
                  first={i === 0}
                  name={NUTRIENT[k].name}
                  value={value}
                  dim={!set}
                  note={set && hasKinds ? KIND_WORD[kindOf(k, kinds)] : null}
                  stacked={stacked}
                  onPress={paused ? undefined : () => open(k)}
                  hint={masked && set ? 'Shows the figures for a moment' : 'Opens the target'}
                  accessibilityLabel={hasKinds ? targetLabel(targets, kinds, k, masked) : `${NUTRIENT[k].name} target, ${!set ? 'no target' : masked ? HIDDEN_LABEL : `${amountText(targets[k] as number)} ${UNIT_WORD[NUTRIENT[k].unit]} a day`}`}
                />
              )
            })}
          </Card>
        </View>
      ))}

      <AppSheet
        ref={sheet}
        onDismiss={() => setEditing(null)}
        // At the largest text the sheet outgrows the screen; the box must scroll clear of the footer.
        scrollable
        footer={
          key && (
            <SheetFooter error={error}>
              <Button label="Save target" onPress={() => parsed?.ok && parsed.value !== null && void save(parsed.value)} disabled={!parsed?.ok || parsed.value === null || unchanged} loading={busy} />
              {current !== undefined && <Button label="Remove target" variant="ghost" size="sm" onPress={() => void save(null)} disabled={busy} />}
            </SheetFooter>
          )
        }
      >
        {key && info && (
          <View style={styles.sheet}>
            <AppText size="lg" weight="black" accessibilityRole="header">{info.name} target</AppText>
            <AppText size="sm" color="inkDim">A number for each day</AppText>
            <Input
              value={text}
              onChangeText={setText}
              placeholder="No target"
              keyboardType={info.digits > 0 ? 'decimal-pad' : 'number-pad'}
              accessibilityLabel={`${info.name} target, ${UNIT_WORD[info.unit]} a day`}
              rightSlot={<AppText size="sm" color="inkDim">{info.unit} a day</AppText>}
              error={parsed && !parsed.ok ? parsed.problem : undefined}
              InputComponent={BottomSheetTextInput}
              size="lg"
            />
            {hasKinds && (
              <SegmentedControl
                segments={[{ key: 'reach', label: KIND_WORD.reach }, { key: 'limit', label: KIND_WORD.limit }]}
                value={kind}
                onChange={setKind}
                accessibilityLabel="Kind of target"
                maxFontSizeMultiplier={2}
              />
            )}
            {!problem && <AppText size="xs" color="inkDim">{hasKinds ? kindLine(kind) : `Snack n Sweat doesn't suggest amounts. Today shows how far you are from it, in ${UNIT_WORD[info.unit]}.`}</AppText>}
          </View>
        )}
      </AppSheet>
    </ScreenScaffold>
  )
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  sheet: { gap: spacing.sm },
})
