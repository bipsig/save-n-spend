// The sign-up and sign-in forms' rules, matching snw-api's (schemas/fields.ts) so the button's
// state tells the truth before the server is asked. Pure, so it's tested under node.
import type { LoginBody, RegisterBody } from '@snack-n-sweat/types'
import { NOTICE_VERSION } from '@/lib/notice'

export type SignUpFields = { email: string; password: string; name: string; adult: boolean; agree: boolean }

// The same shape the server's z.email() accepts in practice: one @, a dot in the domain, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const emailProblem = (email: string): string | null => {
  const e = email.trim()
  if (!e) return null
  if (e.length > 254) return 'That email is too long'
  return EMAIL.test(e) ? null : "That email doesn't look right"
}

export const passwordProblem = (password: string): string | null => {
  if (!password) return null
  if (password.length < 8) return 'Password needs at least 8 characters'
  return password.length > 128 ? 'Password can be at most 128 characters' : null
}

export const nameProblem = (name: string): string | null => (name.trim().length > 60 ? 'Name can be at most 60 characters' : null)

/** Create account is enabled only when both boxes are ticked and every field is valid (design 2.2). */
export const canSignUp = (f: SignUpFields): boolean =>
  f.adult && f.agree && !!f.email.trim() && !!f.password && !emailProblem(f.email) && !passwordProblem(f.password) && !nameProblem(f.name)

export const registerBody = (f: SignUpFields, timeZone: string): RegisterBody => ({
  email: f.email.trim().toLowerCase(),
  password: f.password,
  ...(f.name.trim() ? { name: f.name.trim() } : {}),
  timeZone,
  consent: { noticeVersion: NOTICE_VERSION, adult: true, agree: true },
})

export const canSignIn = (email: string, password: string): boolean => !!email.trim() && !emailProblem(email) && password.length > 0

export const loginBody = (email: string, password: string): LoginBody => ({ email: email.trim().toLowerCase(), password })

/** The phone's zone; a phone that reports none signs up on India's. */
export const phoneZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
  }
  catch {
    return 'Asia/Kolkata'
  }
}
