// Export my data (design 2.8): the server's file from GET /export, written to the cache folder
// and handed to the share sheet, as Save n Spend's exports are. Never from the offline cache.
import * as FileSystem from 'expo-file-system/legacy'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { get, request } from '@/lib/api/client'
import type { HealthReport, ReportSize } from '@/lib/api/contract'
import type { ExportFormat } from '@snack-n-sweat/types'
import { healthPdfHtml, pdfFileName, periodRange, type PdfOptions, type PdfPeriod } from './healthPdf'
import { PDF_MARGINS } from './pdfShell'

export const EXPORT_FORMATS: { key: ExportFormat; label: string; blurb: string }[] = [
  { key: 'json', label: 'JSON', blurb: 'Everything: account, goals, meals, usual meals, your figures, workouts and their exercises, your exercises, routines, weights, water and the consent log.' },
  { key: 'csv', label: 'CSV', blurb: 'Meals, workouts, exercise sets and weights as four tables, for a spreadsheet.' },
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

/** The report's read. `exercises=1` only with the switch on, so a PDF without it asks for exactly what it did before. */
export const reportPath = (range: { from: string; to: string }, opts: Pick<PdfOptions, 'meals' | 'exercises'>): string =>
  `/export/report?from=${range.from}&to=${range.to}&meals=${opts.meals ? 1 : 0}${opts.exercises ? '&exercises=1' : ''}`

/** The PDF report (SNW-60): one read of GET /export/report, never from the cache, laid out on the
 *  phone and printed with expo-print (A4), then handed to the share sheet under a plain name. */
export const exportPdf = async (period: PdfPeriod, opts: Omit<PdfOptions, 'timeZone'>, today: string, timeZone: string): Promise<void> => {
  const range = periodRange(period, today)
  const report = await get<HealthReport>(reportPath(range, opts), { cache: false })
  // iOS ignores CSS @page margins when printing HTML, so the page margins go here.
  const { uri } = await Print.printToFileAsync({ html: healthPdfHtml(report, { ...opts, timeZone }), width: 595, height: 842, margins: PDF_MARGINS })
  const named = `${FileSystem.cacheDirectory}${pdfFileName(range)}`
  await FileSystem.deleteAsync(named, { idempotent: true })
  await FileSystem.moveAsync({ from: uri, to: named })
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this phone.")
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Export my data' })
}

/** The meal and exercise counts behind the sheet's lines, for the period's range. */
export const reportSize = (range: { from: string; to: string }): Promise<ReportSize> =>
  get<ReportSize>(`/export/report/size?from=${range.from}&to=${range.to}`, { cache: false })

export const exportData = async (format: ExportFormat, today: string): Promise<void> => {
  const reply = await request<string>('GET', `/export?format=${format}`, undefined, { cache: false, raw: true })
  const uri = `${FileSystem.cacheDirectory}${exportFileName(reply.headers?.get('Content-Disposition') ?? null, format, today)}`
  await FileSystem.writeAsStringAsync(uri, reply.data)
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this phone.")
  await Sharing.shareAsync(uri, { mimeType: TYPES[format].mimeType, UTI: TYPES[format].uti, dialogTitle: 'Export my data' })
}
