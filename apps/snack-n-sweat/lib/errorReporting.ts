// Sends errors the phone hits to snw-api's log, so a crash is a lookup by Ref rather than a
// guess. Fire-and-forget over a plain fetch, not lib/api/client: a failing report can never
// report itself, show up in the request log, or surface as an error the user has to see.
import { APP_BUILD, APP_VERSION, BASE_URL, versionLabel } from '@/lib/api/base'
import type { ClientErrorBody } from '@/lib/api/contract'
import { makeRequestId } from '@/lib/api/requestId'
import { useSession } from '@/store/session'

export const APP_VERSION_LABEL = versionLabel(APP_VERSION, APP_BUILD)

const MESSAGE_MAX = 300
const STACK_MAX = 4000

/**
 * An error message can quote the value that broke it ("reading 'paneer tikka'"), so every
 * quoted run becomes "·" before it leaves the phone, and the message is cut at 300 characters.
 * iOS types curly quotes, so those count too. An apostrophe inside a word ("can't", "can’t")
 * neither opens nor closes a quote. A quote may span lines: an unpaired one hides up to the next
 * quote, which errs on the side of hiding. snw-api's src/utils/scrub.ts keeps the same rules.
 */
const scrubQuotes = (text: string): string =>
  text
    .replace(/"[^"]*"/g, '"·"')
    .replace(/`[^`]*`/g, '"·"')
    .replace(/(^|[^A-Za-z])'[^']*'/g, '$1"·"')
    .replace(/“[^”]*”/g, '"·"')
    .replace(/‘(?:[^’]|’(?=[A-Za-z]))*’/g, '"·"')

export const scrubMessage = (message: string): string => scrubQuotes(message).slice(0, MESSAGE_MAX)

/** Hermes starts a stack with "Error: <message>", so the stack is scrubbed the same way. */
export const scrubStack = (stack: string): string => scrubQuotes(stack).slice(0, STACK_MAX)

/** The route pattern from expo-router's segments, groups left out: `/food`, `/whats-new/[version]`.
 *  Never a path with its values, so a dish search or an id can't reach the log. */
export const screenPattern = (segments: readonly string[]): string =>
  `/${segments.filter((s) => !(s.startsWith('(') && s.endsWith(')'))).join('/')}`

/** The same pattern from a navigator's route name (`whats-new/[version]`, `whats-new/index`).
 *  A screen's crash boundary uses this: a screen that throws on its first render does so before
 *  the root layout has seen the new segments, so `currentScreen()` would still name the last one. */
export const routeScreen = (routeName: string): string | undefined => {
  // A group's route ((auth)) wraps a whole navigator, so its name doesn't say which screen threw.
  if (routeName.startsWith('(') && routeName.endsWith(')')) return undefined
  return screenPattern(routeName.split('/').filter((s) => s !== 'index'))
}

let screenNow = '/'
export const setCurrentScreen = (screen: string): void => {
  screenNow = screen
}
export const currentScreen = (): string => screenNow

export const clientErrorBody = (error: unknown, screen: string, requestId: string): ClientErrorBody => {
  const err = error instanceof Error ? error : new Error(String(error))
  return {
    message: scrubMessage(err.message || err.name || 'Unknown error') || 'Unknown error',
    ...(err.stack ? { stack: scrubStack(err.stack) } : {}),
    screen: screen.slice(0, 120),
    requestId,
    appVersion: APP_VERSION.slice(0, 20),
  }
}

type ReportOptions = {
  screen?: string
  /** A Ref made ahead, so a screen can show it before the report goes. */
  requestId?: string
  send?: typeof fetch
}

/** Reports one error and returns the Ref it was filed under, for the crash screen to show. */
export const reportError = (
  error: unknown,
  { screen = screenNow, requestId = makeRequestId(), send = fetch }: ReportOptions = {},
): string => {
  const token = useSession.getState().tokens?.accessToken
  try {
    void send(`${BASE_URL}/diagnostics/client-errors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Request-Id': requestId,
        'X-App-Version': APP_VERSION,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(clientErrorBody(error, screen, requestId)),
    }).catch(() => {
      // Offline, asleep or paused: lost to the log, not worth a retry queue.
    })
  }
  catch {
    // Same.
  }
  return requestId
}

type GlobalHandler = (error: Error, isFatal?: boolean) => void
type ErrorUtilsLike = { getGlobalHandler: () => GlobalHandler; setGlobalHandler: (h: GlobalHandler) => void }

let installed = false
/** Reports what nothing else caught (a throw in a timer or a promise), then hands it to React
 *  Native's own handler, so what happens next is unchanged. */
export const installGlobalErrorHandler = (utils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils): void => {
  if (installed || !utils) return
  installed = true
  const previous = utils.getGlobalHandler()
  utils.setGlobalHandler((error, isFatal) => {
    reportError(error)
    previous(error, isFatal)
  })
}
