// Export my data (design 2.8): the server's file from GET /export, written to the cache folder
// and handed to the share sheet, as Save n Spend's exports are. Never from the offline cache.
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { request } from '@/lib/api/client'
import type { ExportFormat } from '@snack-n-sweat/types'

export const EXPORT_FORMATS: { key: ExportFormat; label: string; blurb: string }[] = [
  { key: 'json', label: 'JSON', blurb: 'Everything: account, goals, meals, usual meals, your figures, workouts, weights, water and the consent log.' },
  { key: 'csv', label: 'CSV', blurb: 'Meals, workouts and weights as three tables, for a spreadsheet.' },
]

const TYPES: Record<ExportFormat, { mimeType: string; uti: string }> = {
  json: { mimeType: 'application/json', uti: 'public.json' },
  csv: { mimeType: 'text/csv', uti: 'public.comma-separated-values-text' },
}

/** The server's name for the file (`snack-n-sweat-2026-12-28.json`), or one made from today. */
export const exportFileName = (disposition: string | null, format: ExportFormat, today: string): string => {
  const named = disposition?.match(/filename="([A-Za-z0-9._-]+)"/)?.[1]
  return named ?? `snack-n-sweat-${today}.${format}`
}

export const exportData = async (format: ExportFormat, today: string): Promise<void> => {
  const reply = await request<string>('GET', `/export?format=${format}`, undefined, { cache: false, raw: true })
  const uri = `${FileSystem.cacheDirectory}${exportFileName(reply.headers?.get('Content-Disposition') ?? null, format, today)}`
  await FileSystem.writeAsStringAsync(uri, reply.data)
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this phone.")
  await Sharing.shareAsync(uri, { mimeType: TYPES[format].mimeType, UTI: TYPES[format].uti, dialogTitle: 'Export my data' })
}
