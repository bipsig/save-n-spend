// A typed weight in kg → grams, within the server's 20 to 400 kg. Pure.

export const weightToGrams = (text: string): number | null => {
  const t = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null
  const grams = Math.round(Number(t) * 1000)
  return grams >= 20000 && grams <= 400000 ? grams : null
}

export const weightProblem = (text: string): string | null =>
  !text.trim() || weightToGrams(text) !== null ? null : 'Enter a weight from 20 to 400 kg, like 71.4'
