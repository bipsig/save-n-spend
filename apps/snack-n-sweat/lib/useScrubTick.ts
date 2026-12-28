import { useCallback, useRef } from 'react'
import { haptics } from '@/lib/haptics'

// A chart reports a scrub from every touch move; this ticks only when the touched entry
// changes, like a picker rolling row to row (Save n Spend's pattern, its own code). Compared
// against the index on screen, so a tooltip the screen closed ticks again when reopened.
export const useScrubTick = (active: number | null, onScrub: (i: number | null) => void) => {
  const shown = useRef(active)
  shown.current = active
  return useCallback((i: number | null) => {
    if (i !== shown.current) {
      shown.current = i
      if (i !== null) haptics.select()
    }
    onScrub(i)
  }, [onScrub])
}
