// Hands a logged meal from the row that was tapped to the entry screen, without putting the
// meal in the URL. Read once by the screen that opens.
import type { Meal } from '@snack-n-sweat/types'

let editing: Meal | null = null

export const openForEdit = (meal: Meal): void => {
  editing = meal
}

export const takeEditing = (): Meal | null => {
  const meal = editing
  editing = null
  return meal
}
