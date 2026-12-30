// When two meals are "the same" (design 3.4): the same items by name, quantity and unit, in any
// order. Kcal and the typed text don't count, so an own figure changing a dish's kcal doesn't
// make it another meal. shortcut: snw-api needs this too (batch C's repeat_meal) and will keep its
// own copy beside its normalizeName, with the same test cases, until a runtime package is shared.
import type { MealItem } from '@snack-n-sweat/types'
import { normalizeName } from '@/lib/api/data/findFood'

export const mealSignature = (items: Pick<MealItem, 'name' | 'qty' | 'unit'>[]): string =>
  items
    .map((i) => `${normalizeName(i.name)}|${i.qty}|${normalizeName(i.unit)}`)
    .sort()
    .join(';')
