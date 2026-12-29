// Diagnostics > Test the crash screen. Throws while rendering, on purpose, so the whole path can
// be checked on a real build: the boundary shows the crash screen with a Ref, and the report
// lands under Diagnostics > Server as "App error on crash test". Reached only from Diagnostics.
export default function CrashTest(): never {
  throw new Error('Test crash from Diagnostics, this one is on purpose')
}
