/**
 * Font size for one line whose width at `base` is `naturalWidth`, in a box `boxWidth` wide:
 * `base` when it fits, else just small enough to fit, never below `base * minScale` (the caller
 * then truncates). Rounded down to half a point so a fitting line isn't cut. Widths come from
 * a real text measurement (onTextLayout); 0 means "not measured yet" and keeps `base`.
 */
export const fitFontSize = (naturalWidth: number, boxWidth: number, base: number, minScale: number): number => {
  if (naturalWidth <= 0 || boxWidth <= 0 || naturalWidth <= boxWidth) return base;
  const fit = Math.floor(((base * boxWidth) / naturalWidth) * 2) / 2;
  return Math.max(base * minScale, fit);
};

/** A tooltip's left edge: centred on the point, kept inside the chart and off a right-hand axis. */
export const tooltipLeft = (anchorX: number, chartWidth: number, tipWidth: number, rightInset = 0): number => {
  const max = Math.max(0, chartWidth - rightInset - tipWidth);
  return Math.min(Math.max(anchorX - tipWidth / 2, 0), max);
};
