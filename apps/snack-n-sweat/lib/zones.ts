// The time zone list for Settings > Account (design 2.8): the phone's own list when its Intl has
// one, plus common zones, under today's names; the server checks the pick either way. Pure.

/** Used when the engine can't list zones. */
export const COMMON_ZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Kathmandu', 'Asia/Dhaka', 'Asia/Karachi', 'Asia/Colombo',
  'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam', 'Europe/Madrid', 'Europe/Rome', 'Europe/Zurich', 'Europe/Moscow',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'America/Vancouver', 'America/Sao_Paulo', 'America/Mexico_City',
  'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Cairo', 'Australia/Sydney', 'Australia/Melbourne', 'Australia/Perth', 'Pacific/Auckland', 'UTC',
]

/** Old names some engines still list, with the names people know (and the server accepts). */
const RENAMED: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv',
}

export const todaysName = (zone: string): string => RENAMED[zone] ?? zone

export const allZones = (): string[] => {
  let listed: string[] = []
  try {
    listed = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
  }
  catch {
    // the common list alone
  }
  const names = new Set([...listed.map(todaysName), ...COMMON_ZONES])
  return [...names].sort()
}

/** "kolkata", "new york", "europe/l": matched against the zone with underscores as spaces. */
export const searchZones = (query: string, zones: string[]): string[] => {
  const q = query.trim().toLowerCase().replace(/_/g, ' ')
  if (!q) return zones
  return zones.filter((z) => z.toLowerCase().replace(/_/g, ' ').includes(q))
}

/** "UTC+5:30" for the zone at `now`; empty when the engine can't say. */
export const offsetLabel = (zone: string, now: Date = new Date()): string => {
  let minutes: number
  try {
    // The wall clock in the zone, read as numbers (Hermes can't parse a locale string back).
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute'))
    minutes = Math.round((wall - Math.floor(now.getTime() / 60000) * 60000) / 60000)
  }
  catch {
    return ''
  }
  if (!Number.isFinite(minutes)) return ''
  if (minutes === 0) return 'UTC'
  const sign = minutes < 0 ? '−' : '+'
  const h = Math.floor(Math.abs(minutes) / 60)
  const m = Math.abs(minutes) % 60
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

/** "Asia/Kolkata" → "Kolkata", "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export const cityOf = (zone: string): string => zone.split('/').pop()?.replace(/_/g, ' ') ?? zone
