import Papa from 'papaparse'
import {
  APPROVED_COLUMNS,
  type ApprovedColumn,
  type CampaignKpis,
  type CampaignRecord,
  type ProcessedBatch,
  type QualitySummary,
} from '../types'

const NUMERIC_COLUMNS = [
  'Recipients',
  'Sent',
  'Delivered',
  'Opens',
  'Clicks',
  'Bounces',
  'Unsubs',
] as const

const REQUIRED_COLUMNS = [
  'Campaign name',
  'From email',
  'Subject',
  ...NUMERIC_COLUMNS,
] as const

const HEADER_ALIASES: Record<string, ApprovedColumn> = {
  campaign: 'Campaign name',
}

const NULL_VALUES = new Set(['', 'null', 'none', 'n/a', 'na', 'nan'])
const COUNT_WITH_RATE =
  /^\s*([+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:\(\s*\d+(?:\.\d+)?\s*%\s*\))?\s*$/i
const EMAIL_PATTERN =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i

export function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase()
}

export function createHeaderMap(headers: unknown[]): {
  mapping: Map<number, ApprovedColumn>
  unusedColumns: string[]
} {
  const approved = new Map<string, ApprovedColumn>(
    APPROVED_COLUMNS.map((column) => [normalizeHeader(column), column]),
  )
  for (const [alias, column] of Object.entries(HEADER_ALIASES)) {
    approved.set(alias, column)
  }

  const mapping = new Map<number, ApprovedColumn>()
  const seen = new Map<ApprovedColumn, string>()
  const unusedColumns: string[] = []

  headers.forEach((value, index) => {
    const source = String(value ?? '').trim()
    const column = approved.get(normalizeHeader(value))
    if (!column) {
      if (source) unusedColumns.push(source)
      return
    }
    const previous = seen.get(column)
    if (previous) {
      throw new Error(
        `Two source columns match “${column}”: “${previous}” and “${source}”. Rename or remove one of them.`,
      )
    }
    seen.set(column, source)
    mapping.set(index, column)
  })

  if (mapping.size === 0) {
    throw new Error(
      'No campaign report columns were recognized. Check that the first row contains the report headers.',
    )
  }
  return { mapping, unusedColumns }
}

export function parseCampaignDate(value: unknown): string | null {
  const text = cleanText(value)
  if (!text) return null

  const dayFirst = text.match(
    /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  )
  if (dayFirst) {
    let day = Number(dayFirst[1])
    let month = Number(dayFirst[2])
    if (month > 12 && day <= 12) [day, month] = [month, day]
    let year = Number(dayFirst[3])
    if (year < 100) year += year >= 70 ? 1900 : 2000
    const hour = Number(dayFirst[4] ?? 0)
    const minute = Number(dayFirst[5] ?? 0)
    const second = Number(dayFirst[6] ?? 0)
    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null
    }
    return date.toISOString()
  }

  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function cleanText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return NULL_VALUES.has(text.toLocaleLowerCase()) ? null : text
}

function parseCount(value: unknown): number | null {
  const text = cleanText(value)
  if (text === null) return null
  const match = text.replace(/\u00a0/g, ' ').match(COUNT_WITH_RATE)
  if (!match) return Number.NaN
  const count = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(count) ? count : Number.NaN
}

function blankRecord(sourceFile: string): CampaignRecord {
  return Object.fromEntries([
    ...APPROVED_COLUMNS.map((column) => [column, null]),
    ['_status', 'Valid'],
    ['_reasons', ''],
    ['_sourceFile', sourceFile],
  ]) as CampaignRecord
}

function addReason(
  reasons: string[],
  reason: string,
  rejected: boolean,
): void {
  reasons.push(`${rejected ? 'REJECTED' : 'WARNING'}: ${reason}`)
}

function normalizeRow(
  row: unknown[],
  mapping: Map<number, ApprovedColumn>,
  sourceFile: string,
  missingHeaders: Set<string>,
): CampaignRecord {
  const record = blankRecord(sourceFile)
  const reasons: string[] = []
  const invalidFields = new Set<ApprovedColumn>()

  for (const [index, column] of mapping) {
    const value = row[index]
    if (
      column === 'Recipients' ||
      column === 'Sent' ||
      column === 'Delivered' ||
      column === 'Opens' ||
      column === 'Clicks' ||
      column === 'Bounces' ||
      column === 'Unsubs'
    ) {
      const count = parseCount(value)
      record[column] = count
      if (Number.isNaN(count)) invalidFields.add(column)
    } else if (
      column === 'Send at' ||
      column === 'Started at' ||
      column === 'Finished at'
    ) {
      const raw = cleanText(value)
      record[column] = raw ? parseCampaignDate(raw) : null
      if (raw && !record[column]) invalidFields.add(column)
    } else {
      record[column] = cleanText(value)
    }
  }

  if (record['From email']) {
    record['From email'] = record['From email'].toLocaleLowerCase()
  }

  for (const column of ['Campaign name', 'From email', 'Subject'] as const) {
    if (!record[column]) addReason(reasons, `Missing critical field: ${column}`, true)
  }

  for (const column of REQUIRED_COLUMNS) {
    if (invalidFields.has(column)) {
      addReason(reasons, `Invalid numerical value: ${column}`, true)
    } else if (record[column] === null) {
      const missingHeader = missingHeaders.has(column)
      addReason(
        reasons,
        `${missingHeader ? 'Missing required header' : 'Missing essential metric'}: ${column}`,
        true,
      )
    } else if (
      NUMERIC_COLUMNS.includes(column as (typeof NUMERIC_COLUMNS)[number]) &&
      Number(record[column]) < 0
    ) {
      addReason(reasons, `Negative numerical value: ${column}`, true)
    } else if (
      NUMERIC_COLUMNS.includes(column as (typeof NUMERIC_COLUMNS)[number]) &&
      !Number.isInteger(Number(record[column]))
    ) {
      addReason(reasons, `Metric must be a whole number: ${column}`, true)
    }
  }

  if (record['From email'] && !EMAIL_PATTERN.test(record['From email'])) {
    addReason(reasons, 'Invalid sender email address', true)
  }

  const consistencyChecks: [ApprovedColumn, ApprovedColumn, string][] = [
    ['Delivered', 'Sent', 'Delivered exceeds Sent'],
    ['Bounces', 'Sent', 'Bounces exceed Sent'],
    ['Opens', 'Delivered', 'Opens exceed Delivered'],
    ['Sent', 'Recipients', 'Sent exceeds Recipients'],
  ]
  for (const [left, right, message] of consistencyChecks) {
    const leftValue = record[left] as number | null
    const rightValue = record[right] as number | null
    if (leftValue !== null && rightValue !== null && leftValue > rightValue) {
      addReason(reasons, message, true)
    }
  }

  const started = record['Started at']
  const finished = record['Finished at']
  if (started && finished && new Date(finished) < new Date(started)) {
    addReason(reasons, 'Finished at precedes Started at', true)
  }

  const optionalMetadata = ['Type', 'From name', 'Reply to', 'List'] as const
  if (optionalMetadata.some((column) => !record[column])) {
    addReason(reasons, 'Incomplete optional metadata', false)
  }
  for (const column of ['Send at', 'Started at', 'Finished at'] as const) {
    if (!record[column] && !missingHeaders.has(column)) {
      addReason(reasons, `Missing date/time: ${column}`, false)
    } else if (invalidFields.has(column)) {
      addReason(reasons, `Invalid date/time value: ${column}`, false)
    }
  }

  record._reasons = [...new Set(reasons)].join('; ')
  record._status = reasons.some((reason) => reason.startsWith('REJECTED:'))
    ? 'Rejected'
    : reasons.length
      ? 'Warning'
      : 'Valid'
  return record
}

function findHeaderRow(rows: unknown[][]): number {
  let bestIndex = -1
  let bestCount = 0
  const sampleSize = Math.min(rows.length, 30)
  for (let index = 0; index < sampleSize; index += 1) {
    const values = rows[index] ?? []
    let count = 0
    for (const value of values) {
      const normalized = normalizeHeader(value)
      if (
        APPROVED_COLUMNS.some((column) => normalizeHeader(column) === normalized) ||
        Object.hasOwn(HEADER_ALIASES, normalized)
      ) {
        count += 1
      }
    }
    if (count > bestCount) {
      bestIndex = index
      bestCount = count
    }
  }
  if (bestIndex < 0 || bestCount < 3) {
    throw new Error(
      'Could not find a campaign header row. Include at least the campaign, sender email, and subject columns.',
    )
  }
  return bestIndex
}

export function processRows(
  rows: unknown[][],
  sourceFile: string,
): {
  records: CampaignRecord[]
  missingHeaders: string[]
  unusedColumns: string[]
} {
  if (!rows.length) throw new Error('The selected report is empty.')
  const headerIndex = findHeaderRow(rows)
  const headers = rows[headerIndex] ?? []
  const { mapping, unusedColumns } = createHeaderMap(headers)
  const foundColumns = new Set(mapping.values())
  const missingHeaders = REQUIRED_COLUMNS.filter(
    (column) => !foundColumns.has(column),
  )
  const dataRows = rows.slice(headerIndex + 1).filter((row) =>
    row.some((value) => cleanText(value) !== null),
  )
  if (!dataRows.length) {
    throw new Error('The report contains headers but no campaign records.')
  }

  const records = dataRows.map((row) =>
    normalizeRow(row, mapping, sourceFile, new Set(missingHeaders)),
  )
  markDuplicates(records)
  return { records, missingHeaders: [...missingHeaders], unusedColumns }
}

function markDuplicates(records: CampaignRecord[]): void {
  const seen = new Map<string, number[]>()
  records.forEach((record, index) => {
    if (!record['Campaign name'] || !record['From email'] || !record['Send at']) {
      return
    }
    const key = [
      record['Campaign name'].toLocaleLowerCase(),
      record['From email'],
      record['Send at'],
    ].join('|')
    const matches = seen.get(key) ?? []
    matches.push(index)
    seen.set(key, matches)
  })
  for (const indices of seen.values()) {
    if (indices.length < 2) continue
    for (const index of indices) {
      const record = records[index]
      if (!record._reasons.includes('Duplicate campaign record')) {
        record._reasons = [record._reasons, 'WARNING: Duplicate campaign record']
          .filter(Boolean)
          .join('; ')
      }
      if (record._status === 'Valid') record._status = 'Warning'
    }
  }
}

export function calculateKpis(records: CampaignRecord[]): CampaignKpis {
  const included = records.filter((record) => record._status !== 'Rejected')
  const sum = (column: keyof CampaignRecord) =>
    included.reduce((total, record) => total + (Number(record[column]) || 0), 0)
  const recipients = sum('Recipients')
  const sent = sum('Sent')
  const delivered = sum('Delivered')
  const opens = sum('Opens')
  const clicks = sum('Clicks')
  const bounces = sum('Bounces')
  const unsubs = sum('Unsubs')
  const rate = (numerator: number, denominator: number) =>
    denominator > 0 ? (numerator / denominator) * 100 : 0
  return {
    campaigns: included.length,
    recipients,
    sent,
    delivered,
    opens,
    clicks,
    bounces,
    unsubs,
    deliveryRate: rate(delivered, sent),
    openRate: rate(opens, delivered),
    ctr: rate(clicks, delivered),
    bounceRate: rate(bounces, sent),
    unsubscribeRate: rate(unsubs, delivered),
    deliveryGap: sent - delivered,
  }
}

export function summarizeQuality(
  records: CampaignRecord[],
  unusedColumns: string[],
): QualitySummary {
  return {
    total: records.length,
    valid: records.filter((record) => record._status === 'Valid').length,
    warnings: records.filter((record) => record._status === 'Warning').length,
    rejected: records.filter((record) => record._status === 'Rejected').length,
    duplicates: records.filter((record) =>
      record._reasons.includes('Duplicate campaign record'),
    ).length,
    missingValues: records.reduce(
      (count, record) =>
        count +
        APPROVED_COLUMNS.filter((column) => record[column] === null).length,
      0,
    ),
    invalidValues: records.filter((record) =>
      record._reasons.includes('Invalid numerical value'),
    ).length,
    unusedColumns: new Set(unusedColumns).size,
  }
}

async function fileRows(file: File): Promise<unknown[][]> {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase()
  if (extension === 'csv') {
    const contents = await file.text()
    const parsed = Papa.parse<unknown[]>(contents, {
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
    })
    if (parsed.errors.length) {
      const firstError = parsed.errors[0]
      throw new Error(`CSV parsing failed on row ${firstError.row ?? '?'}: ${firstError.message}`)
    }
    return parsed.data as unknown[][]
  }
  if (extension === 'xlsx' || extension === 'xls') {
    const XLSX = await import('@e965/xlsx')
    const workbook = XLSX.read(await file.arrayBuffer(), {
      type: 'array',
      cellDates: false,
    })
    const sheetName = workbook.SheetNames[0]
    if (!sheetName) throw new Error('The workbook contains no sheets.')
    return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    })
  }
  throw new Error('Unsupported file type. Choose CSV, XLSX, or XLS.')
}

export async function processFiles(files: File[]): Promise<ProcessedBatch> {
  if (!files.length) throw new Error('Choose at least one campaign report.')
  const records: CampaignRecord[] = []
  const fileErrors: string[] = []
  const missingHeaders: string[] = []
  const unusedColumns: string[] = []
  const processedFiles: string[] = []

  for (const file of files) {
    try {
      const rows = await fileRows(file)
      const processed = processRows(rows, file.name)
      records.push(...processed.records)
      missingHeaders.push(
        ...processed.missingHeaders.map((column) => `${file.name}: ${column}`),
      )
      unusedColumns.push(...processed.unusedColumns)
      processedFiles.push(file.name)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      fileErrors.push(`${file.name}: ${message}`)
    }
  }

  if (!records.length) {
    throw new Error(
      `No files could be processed.\n${fileErrors.join('\n') || 'No campaign rows were found.'}`,
    )
  }
  markDuplicates(records)
  return {
    records,
    files: processedFiles,
    fileErrors,
    missingHeaders,
    unusedColumns: [...new Set(unusedColumns)],
    summary: summarizeQuality(records, unusedColumns),
  }
}

