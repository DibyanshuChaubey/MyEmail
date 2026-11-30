import Papa from 'papaparse'
import { APPROVED_COLUMNS, type CampaignRecord, type QualitySummary } from '../types'
import { calculateKpis } from './processing'

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportRows(records: CampaignRecord[]): Record<string, unknown>[] {
  return records.map((record) => ({
    ...Object.fromEntries(APPROVED_COLUMNS.map((column) => [column, record[column]])),
    'Validation status': record._status,
    'Validation notes': record._reasons,
    'Source file': record._sourceFile,
  }))
}

export function exportCsv(records: CampaignRecord[]): void {
  const csv = Papa.unparse(exportRows(records), { newline: '\r\n' })
  saveBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), 'campaigns-cleaned.csv')
}

export async function exportExcel(
  records: CampaignRecord[],
  summary: QualitySummary,
  allRecords: CampaignRecord[] = records,
): Promise<void> {
  const XLSX = await import('@e965/xlsx')
  const kpis = calculateKpis(records)
  const workbook = XLSX.utils.book_new()
  const overview = [
    ['Campaign Intelligence Studio'],
    ['Generated', new Date().toLocaleString()],
    [],
    ['Metric', 'Value'],
    ['Campaigns', kpis.campaigns],
    ['Recipients', kpis.recipients],
    ['Sent', kpis.sent],
    ['Delivered', kpis.delivered],
    ['Delivery rate', `${kpis.deliveryRate.toFixed(2)}%`],
    ['Open rate', `${kpis.openRate.toFixed(2)}%`],
    ['Click-through rate', `${kpis.ctr.toFixed(2)}%`],
    ['Bounce rate', `${kpis.bounceRate.toFixed(2)}%`],
    ['Unsubscribe rate', `${kpis.unsubscribeRate.toFixed(2)}%`],
    [],
    ['Data quality'],
    ['Valid', summary.valid],
    ['Warnings', summary.warnings],
    ['Rejected', summary.rejected],
    ['Duplicates', summary.duplicates],
  ]
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(overview),
    'Overview',
  )
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(exportRows(records)),
    'Campaigns',
  )
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(
      exportRows(allRecords.filter((record) => record._status === 'Rejected')),
    ),
    'Rejected records',
  )
  XLSX.writeFile(workbook, 'campaign-intelligence.xlsx')
}

export async function exportPdf(
  records: CampaignRecord[],
  summary: QualitySummary,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const kpis = calculateKpis(records)
  const pdf = new jsPDF({ orientation: 'landscape' })
  pdf.setFillColor(18, 30, 52)
  pdf.rect(0, 0, 297, 36, 'F')
  pdf.setTextColor(255, 255, 255)
  pdf.setFontSize(20)
  pdf.text('Campaign performance report', 16, 17)
  pdf.setFontSize(9)
  pdf.text(`Prepared ${new Date().toLocaleDateString()}`, 16, 26)
  pdf.setTextColor(25, 35, 50)
  pdf.setFontSize(11)
  pdf.text(
    `Campaigns ${kpis.campaigns}     Sent ${kpis.sent.toLocaleString()}     Delivered ${kpis.delivered.toLocaleString()}     Delivery ${kpis.deliveryRate.toFixed(2)}%     Open ${kpis.openRate.toFixed(2)}%     CTR ${kpis.ctr.toFixed(2)}%`,
    16,
    48,
  )
  pdf.setFontSize(9)
  pdf.text(
    `Data quality: ${summary.valid} valid · ${summary.warnings} warnings · ${summary.rejected} rejected · ${summary.duplicates} duplicate records`,
    16,
    56,
  )
  pdf.text('Opens and clicks are shown as reported by the source; they may include automated activity.', 16, 63)
  autoTable(pdf, {
    startY: 70,
    head: [[
      'Campaign',
      'Sender',
      'Sent',
      'Delivered',
      'Delivery',
      'Opens',
      'Open rate',
      'Clicks',
      'CTR',
      'Bounces',
      'Unsubs',
      'Status',
    ]],
    body: records.slice(0, 500).map((record) => {
      const sent = record.Sent ?? 0
      const delivered = record.Delivered ?? 0
      return [
        record['Campaign name'] ?? '',
        record['From email'] ?? '',
        sent.toLocaleString(),
        delivered.toLocaleString(),
        `${sent ? ((delivered / sent) * 100).toFixed(1) : '0.0'}%`,
        (record.Opens ?? 0).toLocaleString(),
        `${delivered ? (((record.Opens ?? 0) / delivered) * 100).toFixed(1) : '0.0'}%`,
        (record.Clicks ?? 0).toLocaleString(),
        `${delivered ? (((record.Clicks ?? 0) / delivered) * 100).toFixed(2) : '0.00'}%`,
        (record.Bounces ?? 0).toLocaleString(),
        (record.Unsubs ?? 0).toLocaleString(),
        record._status,
      ]
    }),
    styles: { fontSize: 7, cellPadding: 2 },
    headStyles: { fillColor: [30, 76, 142] },
    alternateRowStyles: { fillColor: [245, 247, 250] },
  })
  saveBlob(pdf.output('blob'), 'campaign-intelligence-report.pdf')
}

export function downloadTemplate(): void {
  const headers = [...APPROVED_COLUMNS]
  const csv = Papa.unparse([headers])
  saveBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), 'campaign-report-template.csv')
}

