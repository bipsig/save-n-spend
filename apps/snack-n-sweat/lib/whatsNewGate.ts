// When the post-update sheet may appear. Pure, so the rule is tested without React;
// components/whatsNew/WhatsNewHost gathers the inputs. App lock (SNW-52) and the tour
// (SNW-59) add their own conditions when they land.

export interface SheetGate {
  /** The store is read and has a sheet for this version. */
  hasSheet: boolean
  signedIn: boolean
  /** No newer notice waiting: that screen comes first. */
  consentCurrent: boolean
  /** The wake gate has opened. */
  awake: boolean
  /** On one of the four tabs, not a pushed screen or a modal. */
  onTabs: boolean
}

export const showsSheet = (g: SheetGate): boolean => g.hasSheet && g.signedIn && g.consentCurrent && g.awake && g.onTabs
