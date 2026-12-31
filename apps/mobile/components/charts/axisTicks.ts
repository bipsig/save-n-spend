/** Ticks whose labels differ, first of each kept: a flat or tiny range rounds every tick to the
 *  same label, which printed "₹0" four times over itself (gaps row 313). Pass the unmasked
 *  label, or privacy mode would leave one tick. */
export const distinctTicks = (ticks: number[], label: (v: number) => string): number[] => {
  const seen = new Set<string>();
  return ticks.filter((v) => {
    const text = label(v);
    if (seen.has(text)) return false;
    seen.add(text);
    return true;
  });
};
