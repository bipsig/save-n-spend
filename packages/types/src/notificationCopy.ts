// The words of every notification the reminder job and the phone both write: the API's bell
// and push (jobs/reminderJob.ts, services/goalAlertService.ts) and the phone's local banners
// (apps/mobile/lib/localNotifications.ts). One copy, so a banner and its bell row read alike
// (gaps row 84).
//
// shortcut: the API can't load this package at run time (Render runs plain `node dist/`), so
// apps/api/src/utils/notificationCopy.ts is this file byte for byte, and a test there fails if
// the two differ. No imports, so the copy compiles in both places. Drop the copy when the API
// build bundles workspace packages.

/** A notification before privacy mode is applied. The title never carries an amount; the body
 *  may. `privateBody` is the body with every amount left out, or null for a title-only banner. */
export type Notice = {
  title: string
  body: string
  privateBody: string | null
}

const MINUS = '\u2212'

const groupIndian = (whole: number): string => {
  const digits = String(whole)
  if (digits.length <= 3) return digits
  return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')},${digits.slice(-3)}`
}

/** Integer paise as exact rupees: 839950 -> "₹8,399.50", -45000 -> "−₹450.00". */
export const noticeMoney = (paise: number): string => {
  const rounded = Math.round(paise)
  const abs = Math.abs(rounded)
  const text = `₹${groupIndian(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, '0')}`
  return rounded < 0 ? `${MINUS}${text}` : text
}

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** When something is due, in whole zone-local days (negative is late): "overdue by 3 days",
 *  "due today", "due tomorrow", "due in 3 days". Lower case; capitalise it at a line start. */
export const duePhrase = (days: number): string => {
  const n = Math.abs(days)
  const unit = n === 1 ? 'day' : 'days'
  if (days < 0) return `overdue by ${n} ${unit}`
  if (days === 0) return 'due today'
  if (days === 1) return 'due tomorrow'
  return `due in ${n} ${unit}`
}

/** Money in and out over a closed period. `expenses` holds each closed trip as one expense. */
export type NoticeFlow = { income: number; expenses: number }

/** The sentence every digest carries. */
export const flowLine = ({ income, expenses }: NoticeFlow): string => {
  const net = income - expenses
  return `Spent ${noticeMoney(expenses)}, earned ${noticeMoney(income)}`
    + (net >= 0 ? ` — ${noticeMoney(net)} put aside.` : ` — ${noticeMoney(-net)} more than you earned.`)
}

/** `day` is "11 Sep". `nudge` is the phone's stale person-balance line; null when there is none.
 *  Null when the day had neither money moving nor a nudge. */
export const dailyNotice = (day: string, flow: NoticeFlow | null, nudge: string | null = null): Notice | null => {
  if (!flow && !nudge) return null
  return {
    title: `${day} in review`,
    body: [flow ? flowLine(flow) : null, nudge].filter(Boolean).join(' · '),
    privateBody: 'Your daily summary is ready.',
  }
}

/** `from` and `to` are the week's first and last days, "2 Nov" and "8 Nov". */
export const weeklyNotice = (from: string, to: string, flow: NoticeFlow): Notice => ({
  title: `${from}–${to} in review`,
  body: flowLine(flow),
  privateBody: 'Your weekly summary is ready.',
})

/** The month's top slice as Insights shows it (a parent category, or Trips) and its biggest
 *  sub-category, if it has one. */
export type TopCategory = { name: string; total: number; mostly: string | null }

/** " Most went to Bills & Utilities — ₹33,250.00, mostly Rent." */
export const topCategoryLine = (top: TopCategory | null): string =>
  top ? ` Most went to ${top.name} — ${noticeMoney(top.total)}${top.mostly ? `, mostly ${top.mostly}` : ''}.` : ''

/** `month` is "November 2026". */
export const monthlyNotice = (month: string, flow: NoticeFlow, top: TopCategory | null): Notice => ({
  title: `${month} in review`,
  body: flowLine(flow) + topCategoryLine(top),
  privateBody: 'Your monthly summary is ready.',
})

export type BillWhen = 'overdue' | 'today' | 'due'

/**
 * A bill's reminder. A SIP bill funds an investment, so it reads as investing rather than
 * paying. With privacy on every bill keeps its date or its days late. Null when the bill is
 * further off than its reminder lead.
 */
export const billNotice = (
  { name, amount, sip, days, lead, on }: { name: string; amount: number; sip: boolean; days: number; lead: number; on: string },
): (Notice & { when: BillWhen }) | null => {
  const money = noticeMoney(amount)
  const due = duePhrase(days)
  if (days < 0) {
    return sip
      ? { when: 'overdue', title: `${name} — SIP overdue`, body: `${money} to invest, ${due}.`, privateBody: `To invest, ${due}.` }
      : { when: 'overdue', title: `${name} is overdue`, body: `${money}, ${due}.`, privateBody: `${upperFirst(due)}.` }
  }
  if (days === 0) {
    return sip
      ? { when: 'today', title: `Time to invest — ${name}`, body: `${money} to invest today.`, privateBody: 'To invest today.' }
      : { when: 'today', title: `${name} is due today`, body: `${money} due today.`, privateBody: null }
  }
  if (days > lead) return null
  return sip
    ? { when: 'due', title: `${name} · ${due}`, body: `${money} to invest on ${on}.`, privateBody: `To invest on ${on}.` }
    : { when: 'due', title: `${name} ${due}`, body: `${money} due on ${on}.`, privateBody: `Due on ${on}.` }
}

/** `remaining` is paise. */
export const goalDeadlineNotice = (name: string, days: number, remaining: number): Notice => ({
  title: `${name} is ${duePhrase(days)}`,
  body: `${noticeMoney(remaining)} still to go.`,
  privateBody: null,
})

/** `saved` and `target` are paise. The percentage stays in the title: how far along, not how much. */
export const goalMilestoneNotice = (name: string, milestone: number, saved: number, target: number): Notice =>
  milestone === 100
    ? { title: `${name} is fully funded 🎉`, body: `You've saved the whole ${noticeMoney(target)}.`, privateBody: null }
    : { title: `${name} is ${milestone}% there`, body: `${noticeMoney(saved)} of ${noticeMoney(target)} saved.`, privateBody: null }

/** No amounts, so privacy mode leaves it as it is. */
export const investmentNotice = (holdings: number): Notice => {
  const body = `Update what your ${plural(holdings, 'investment')} ${holdings === 1 ? 'is' : 'are'} worth today to keep your net worth and returns accurate.`
  return { title: 'Time to update your investments', body, privateBody: body }
}

/** No amounts, so privacy mode leaves it as it is. */
export const recurringNotice = (titles: string[]): Notice => {
  const one = titles.length === 1
  const body = `Turn ${one ? 'it' : 'them'} into ${one ? 'a bill' : 'bills'} to get reminded before ${one ? "it's" : "they're"} due.`
  return {
    title: one ? `${titles[0]} looks like a monthly payment` : `${plural(titles.length, 'payment')} look like they repeat`,
    body,
    privateBody: body,
  }
}

/** The stale person-balance line the phone's daily digest carries. `balance` is paise,
 *  positive when they owe you; `since` is "11 Sep". */
export const owedLine = (name: string, balance: number, since: string): string =>
  balance > 0
    ? `${name} has owed you ${noticeMoney(balance)} since ${since}`
    : `You've owed ${name} ${noticeMoney(-balance)} since ${since}`

/** An item name in a notification: the user's own title, cut to 40 characters. */
const itemName = (title: string): string => {
  const t = title.trim()
  return t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t
}

/** A return window closing (2.9.0). No amounts, so privacy mode leaves it as it is. `on` is
 *  "Mon, 7 Dec". */
export const returnNotice = (title: string, days: number, on: string): Notice => {
  const name = itemName(title)
  if (days === 0) return { title: `Last day to return ${name}`, body: 'The return window closes today.', privateBody: 'The return window closes today.' }
  const body = `${name} · return by ${on}.`
  return { title: `Return window closes ${days === 1 ? 'tomorrow' : `in ${days} days`}`, body, privateBody: body }
}

/** A warranty ending (2.9.0). No amounts. */
export const warrantyNotice = (title: string, days: number, on: string): Notice => {
  const body = `${itemName(title)} · covered until ${on}. Claim before then if anything's wrong.`
  return { title: `Warranty ends ${days === 1 ? 'tomorrow' : `in ${days} days`}`, body, privateBody: body }
}
