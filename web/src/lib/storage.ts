import { openDB, type DBSchema } from 'idb'
import type { CampaignKpis, CampaignRecord, QualitySummary, SavedReport } from '../types'

interface CampaignStudioDb extends DBSchema {
  reports: {
    key: string
    value: SavedReport
    indexes: { 'created-at': string }
  }
  reportRecords: {
    key: string
    value: { reportId: string; records: CampaignRecord[] }
  }
}

const database = openDB<CampaignStudioDb>('campaign-intelligence-studio', 1, {
  upgrade(db) {
    const reports = db.createObjectStore('reports', { keyPath: 'id' })
    reports.createIndex('created-at', 'createdAt')
    db.createObjectStore('reportRecords', { keyPath: 'reportId' })
  },
})

export async function listSavedReports(): Promise<SavedReport[]> {
  const db = await database
  const reports = await db.getAllFromIndex('reports', 'created-at')
  return reports.reverse()
}

export async function saveReport(
  name: string,
  files: string[],
  records: CampaignRecord[],
  summary: QualitySummary,
  kpis: CampaignKpis,
): Promise<SavedReport> {
  const report: SavedReport = {
    id: crypto.randomUUID(),
    name,
    createdAt: new Date().toISOString(),
    summary,
    kpis,
    files,
  }
  const db = await database
  const transaction = db.transaction(['reports', 'reportRecords'], 'readwrite')
  await Promise.all([
    transaction.objectStore('reports').put(report),
    transaction.objectStore('reportRecords').put({ reportId: report.id, records }),
  ])
  await transaction.done
  return report
}

export async function loadSavedReport(
  reportId: string,
): Promise<CampaignRecord[] | undefined> {
  const db = await database
  const report = await db.get('reportRecords', reportId)
  return report?.records
}

