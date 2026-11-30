export const APPROVED_COLUMNS = [
  'Type',
  'Campaign name',
  'From name',
  'From email',
  'Reply to',
  'Subject',
  'Send at',
  'Started at',
  'Finished at',
  'Status',
  'List',
  'Recipients',
  'Sent',
  'Delivered',
  'Opens',
  'Clicks',
  'Bounces',
  'Unsubs',
] as const

export type ApprovedColumn = (typeof APPROVED_COLUMNS)[number]
export type RecordStatus = 'Valid' | 'Warning' | 'Rejected'

export interface CampaignRecord {
  Type: string | null
  'Campaign name': string | null
  'From name': string | null
  'From email': string | null
  'Reply to': string | null
  Subject: string | null
  'Send at': string | null
  'Started at': string | null
  'Finished at': string | null
  Status: string | null
  List: string | null
  Recipients: number | null
  Sent: number | null
  Delivered: number | null
  Opens: number | null
  Clicks: number | null
  Bounces: number | null
  Unsubs: number | null
  _status: RecordStatus
  _reasons: string
  _sourceFile: string
}

export interface CampaignKpis {
  campaigns: number
  recipients: number
  sent: number
  delivered: number
  opens: number
  clicks: number
  bounces: number
  unsubs: number
  deliveryRate: number
  openRate: number
  ctr: number
  bounceRate: number
  unsubscribeRate: number
  deliveryGap: number
}

export interface QualitySummary {
  total: number
  valid: number
  warnings: number
  rejected: number
  duplicates: number
  missingValues: number
  invalidValues: number
  unusedColumns: number
}

export interface ProcessedBatch {
  records: CampaignRecord[]
  files: string[]
  fileErrors: string[]
  missingHeaders: string[]
  unusedColumns: string[]
  summary: QualitySummary
}

export interface SavedReport {
  id: string
  name: string
  createdAt: string
  summary: QualitySummary
  kpis: CampaignKpis
  files: string[]
}

