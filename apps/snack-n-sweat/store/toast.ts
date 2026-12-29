// The app's one channel for "that happened": a short line at the top of the screen, with at
// most one action (Undo). Save n Spend's pattern, its own code. A store, so a helper in lib/
// can report an outcome without being a component. Free of any client import.
import { AccessibilityInfo } from 'react-native'
import { create } from 'zustand'
import { haptics } from '@/lib/haptics'

export type ToastTone = 'success' | 'error' | 'info'

export interface ToastAction {
  label: string
  onPress: () => void
}

export interface Toast {
  id: number
  tone: ToastTone
  message: string
  action?: ToastAction
}

const PLAIN_MS = 2800
/** An actionable toast stays as long as its undo window. */
const ACTION_MS = 5000

interface ToastState {
  current: Toast | null
  show: (tone: ToastTone, message: string, action?: ToastAction) => void
  dismiss: () => void
}

let nextId = 1
let timer: ReturnType<typeof setTimeout> | null = null

const FEEL: Record<ToastTone, () => void> = { success: haptics.success, error: haptics.error, info: haptics.tap }

export const useToast = create<ToastState>((set) => ({
  current: null,
  // One at a time: a second replaces the first. An earlier toast's undo keeps its own clock.
  show: (tone, message, action) => {
    if (timer) clearTimeout(timer)
    FEEL[tone]()
    set({ current: { id: nextId++, tone, message, action } })
    AccessibilityInfo.announceForAccessibility?.(action ? `${message}. ${action.label}` : message)
    timer = setTimeout(() => set({ current: null }), action ? ACTION_MS : PLAIN_MS)
  },
  dismiss: () => {
    if (timer) clearTimeout(timer)
    timer = null
    set({ current: null })
  },
}))

export const toast = {
  success: (message: string) => useToast.getState().show('success', message),
  error: (message: string) => useToast.getState().show('error', message),
  info: (message: string) => useToast.getState().show('info', message),
  fromError: (err: unknown, fallback: string) => useToast.getState().show('error', err instanceof Error && err.message ? err.message : fallback),
  action: (tone: ToastTone, message: string, action: ToastAction) => useToast.getState().show(tone, message, action),
} as const
