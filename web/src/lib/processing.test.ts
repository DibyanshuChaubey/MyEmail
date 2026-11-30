import { describe, expect, it } from 'vitest'
import { calculateKpis, processFiles, processRows, parseCampaignDate } from './processing'

const headers = [
  'Type', 'Campaign', 'From name', 'From email', 'Reply to', 'Subject',
  'Send at', 'Started at', 'Finished at', 'Status', 'List', 'Recipients',
  'Sent', 'Delivered', 'Opens', 'Clicks', 'Bounces', 'Unsubs',
]

const firstRow = [
  'regular', 'Spring campaign', 'Campaign team', 'TEAM@EXAMPLE.COM',
  'reply@example.com', 'A useful update', '20-11-26 17:12',
  '20-11-26 17:14', '20-11-26 17:15', 'sent', 'Customers', '1,200',
  '1,200', '1,200 (100%)', '330 (27.50%)', '12 (1.00%)',
  '2 (0.17%)', '1 (0.08%)',
]

describe('campaign file normalization', () => {
  it('maps Campaign, keeps only approved columns, and parses count-plus-rate cells', () => {
    const sourceHeaders = [...headers, 'To name', 'Subject Encoded']
    const sourceRow = [...firstRow, '[EMAIL]', 'ignored content']
    const result = processRows([sourceHeaders, sourceRow], 'report.csv')
    const campaign = result.records[0]

    expect(result.records).toHaveLength(1)
    expect(result.unusedColumns).toEqual(['To name', 'Subject Encoded'])
    expect(campaign['Campaign name']).toBe('Spring campaign')
    expect(campaign['From email']).toBe('team@example.com')
    expect(campaign.Delivered).toBe(1200)
    expect(campaign.Opens).toBe(330)
    expect(campaign._reasons).toBe('')
    expect(campaign._status).toBe('Valid')
    expect(campaign).not.toHaveProperty('To name')
  })

  it('parses day-first report timestamps deterministically', () => {
    expect(parseCampaignDate('20-11-26 17:12')).toBe('2026-11-20T17:12:00.000Z')
    expect(parseCampaignDate('11/20/26 17:12')).toBe('2026-11-20T17:12:00.000Z')
    expect(parseCampaignDate('not a date')).toBeNull()
  })

  it('calculates aggregate rates from total counts', () => {
    const rows = processRows([
      headers,
      firstRow,
      [...firstRow.slice(0, 1), 'Second campaign', ...firstRow.slice(2, 11),
        '800', '800', '720', '180', '9', '4', '2'],
    ], 'batch.csv').records
    const kpis = calculateKpis(rows)

    expect(kpis.sent).toBe(2000)
    expect(kpis.delivered).toBe(1920)
    expect(kpis.deliveryRate).toBe(96)
    expect(kpis.openRate).toBeCloseTo((510 / 1920) * 100)
  })

  it('rejects rows with missing essential headers and preserves the reason', () => {
    const reducedHeaders = headers.filter((header) => header !== 'Sent')
    const reducedRow = firstRow.filter((_, index) => headers[index] !== 'Sent')
    const result = processRows([reducedHeaders, reducedRow], 'incomplete.csv')

    expect(result.missingHeaders).toContain('Sent')
    expect(result.records[0]._status).toBe('Rejected')
    expect(result.records[0]._reasons).toContain('Missing required header: Sent')
  })

  it('rejects invalid counts but does not infer a click/open counting mismatch', () => {
    const invalid = [...firstRow]
    invalid[12] = 'not a count'
    const invalidResult = processRows([headers, invalid], 'invalid.csv')
    expect(invalidResult.records[0]._status).toBe('Rejected')
    expect(invalidResult.records[0]._reasons).toContain('Invalid numerical value: Sent')
    const mixedKpis = calculateKpis([
      ...invalidResult.records,
      ...processRows([headers, firstRow], 'valid.csv').records,
    ])
    expect(mixedKpis.campaigns).toBe(1)
    expect(mixedKpis.sent).toBe(1200)

    const clicksExceedOpens = [...firstRow]
    clicksExceedOpens[14] = '5'
    clicksExceedOpens[15] = '8'
    const compatibilityResult = processRows([headers, clicksExceedOpens], 'counts.csv')
    expect(compatibilityResult.records[0]._status).toBe('Valid')
  })

  it('keeps duplicates and flags them as warnings', () => {
    const result = processRows([headers, firstRow, firstRow], 'duplicates.csv')
    expect(result.records).toHaveLength(2)
    expect(result.records.every((record) => record._status === 'Warning')).toBe(true)
    expect(result.records[0]._reasons).toContain('Duplicate campaign record')
  })

  it('continues a mixed batch and finds duplicate campaigns across files', async () => {
    const csv = (row: unknown[]) =>
      [headers, row]
        .map((values) =>
          values.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','),
        )
        .join('\n')
    const first = new File([csv(firstRow)], 'first.csv', { type: 'text/csv' })
    const second = new File([csv(firstRow)], 'second.csv', { type: 'text/csv' })
    const malformed = new File(['unrelated,columns\nx,y'], 'other.csv', { type: 'text/csv' })

    const result = await processFiles([first, malformed, second])

    expect(result.records).toHaveLength(2)
    expect(result.fileErrors).toHaveLength(1)
    expect(result.fileErrors[0]).toContain('other.csv')
    expect(result.summary.duplicates).toBe(2)
    expect(result.records.every((record) => record._status === 'Warning')).toBe(true)
  })
})

