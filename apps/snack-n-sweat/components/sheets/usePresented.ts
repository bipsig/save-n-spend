import { useEffect, useRef } from 'react'
import type { BottomSheetModal } from '@gorhom/bottom-sheet'

// AppSheet is opened by ref, as in Save n Spend; this app's sheets are opened by state (an item
// to edit, `visible`). This keeps the two in step: true presents, false dismisses one that was
// presented. The sheet's own closes (swipe, backdrop) reach the owner through `onDismiss`.
export function usePresented(open: boolean) {
  const ref = useRef<BottomSheetModal>(null)
  const shown = useRef(false)
  useEffect(() => {
    if (open) {
      ref.current?.present()
      shown.current = true
    }
    else if (shown.current) {
      ref.current?.dismiss()
      shown.current = false
    }
  }, [open])
  return ref
}
