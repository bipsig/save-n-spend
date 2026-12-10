// Typed text to money. Pure (no store), so node:test can import it.

export const parseMoney = (value: string): number => {
  value = value.replace(/[^0-9.]/g, "");
  const floatedValue = parseFloat(value);
  if (isNaN(floatedValue)) {
    return NaN;
  }
  const paiseValue = Math.round(floatedValue * 100);

  return paiseValue;
}
