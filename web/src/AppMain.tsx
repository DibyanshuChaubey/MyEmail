import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowLeft, ArrowRight, CalendarDays,
  Check, CheckCircle2, Clock3, Database, FileDown, FileSpreadsheet,
  History, LayoutDashboard, LoaderCircle, LockKeyhole, Mail, Search,
  Settings, ShieldCheck, Type, Upload, Users, X, XCircle,
  type LucideIcon,
} from 'lucide-react'
import {
  lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState,
  type ChangeEvent, type DragEvent, type ReactNode,
} from 'react'
import { calculateKpis, summarizeQuality } from './lib/processing'
import { buildInsights, MINIMUM_SENT, type CampaignInsight } from './lib/insights'
import { downloadTemplate, exportCsv, exportExcel, exportPdf } from './lib/exports'
import { listSavedReports, loadSavedReport, saveReport } from './lib/storage'
import type {
  CampaignKpis, CampaignRecord, ProcessedBatch, QualitySummary, SavedReport,
} from './types'
import './App.css'

const DashboardCharts = lazy(() => import('./DashboardCharts'))

type PageId = 'dashboard' | 'upload' | 'campaigns' | 'senders' | 'subjects' |
  'execution' | 'quality' | 'anomalies' | 'history' | 'exports' | 'settings'

const groups: { title: string; items: { id: PageId; label: string; icon: LucideIcon }[] }[] = [
  { title: 'WORKSPACE', items: [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  ] },
  { title: 'ANALYZE', items: [
    { id: 'campaigns', label: 'Campaigns', icon: Mail },
    { id: 'senders', label: 'Senders', icon: Users },
    { id: 'subjects', label: 'Subject lines', icon: Type },
    { id: 'execution', label: 'Send activity', icon: Clock3 },
  ] },
  { title: 'REVIEW', items: [
    { id: 'quality', label: 'Data quality', icon: ShieldCheck },
    { id: 'anomalies', label: 'Needs attention', icon: Activity },
    { id: 'exports', label: 'Export reports', icon: ArrowDownToLine },
    { id: 'history', label: 'History', icon: History },
  ] },
  { title: 'PREFERENCES', items: [{ id: 'settings', label: 'Settings', icon: Settings }] },
]

const pageInfo: Record<PageId, { title: string; subtitle: string }> = {
  dashboard: { title: 'Campaign overview', subtitle: 'A clear picture of how your campaigns are performing.' },
  upload: { title: 'Import reports', subtitle: 'Add CSV or Excel reports to review their performance.' },
  campaigns: { title: 'Campaign performance', subtitle: 'Compare delivery and engagement campaign by campaign.' },
  senders: { title: 'Sender analysis', subtitle: 'Understand how results vary by sender and domain.' },
  subjects: { title: 'Subject line analysis', subtitle: 'Compare reported outcomes across your subject lines.' },
  execution: { title: 'Send activity', subtitle: 'Review timing, duration, throughput, and campaign status.' },
  quality: { title: 'Data quality', subtitle: 'Check missing details, warnings, and rejected records.' },
  anomalies: { title: 'Needs attention', subtitle: 'Review metrics that cross the current reporting thresholds.' },
  history: { title: 'Report history', subtitle: 'Open earlier reports saved in this browser.' },
  exports: { title: 'Export reports', subtitle: 'Download the filtered data or a management-ready summary.' },
  settings: { title: 'Settings', subtitle: 'Your data and privacy preferences.' },
}

const integer = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
const rateNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 1 })
const number = (value: number) => integer.format(value)
const rate = (value: number) => `${rateNumber.format(value)}%`
const dateLabel = (value: string | null) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}
const domainOf = (email: string | null) => email?.split('@')[1]?.toLocaleLowerCase() ?? 'Unknown'
const safeRatio = (part: number | null, whole: number | null) => whole ? ((part ?? 0) / whole) * 100 : 0

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`surface-card ${className}`}>{children}</section>
}

function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  return <div className="section-title-row"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div></div>
}

function EmptyState({ icon: Icon, title, detail }: {
  icon: LucideIcon; title: string; detail: string
}) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={22} /></div><h3>{title}</h3><p>{detail}</p></div>
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`status-badge ${status.toLocaleLowerCase()}`}>{status}</span>
}

function SummaryPill({ label, value, tone = '' }: { label: string; value: number; tone?: string }) {
  return <div className={`summary-pill ${tone}`}><span>{label}</span><strong>{number(value)}</strong></div>
}

type Column = { label: string; value: (record: CampaignRecord) => ReactNode; className?: string }
function DataTable({ rows, columns, emptyTitle = 'Nothing to show yet', emptyDetail = 'Import a report to see records here.' }: {
  rows: CampaignRecord[]; columns: Column[]; emptyTitle?: string; emptyDetail?: string
}) {
  if (!rows.length) return <EmptyState icon={FileSpreadsheet} title={emptyTitle} detail={emptyDetail} />
  return <div className="table-scroll"><table className="data-table">
    <thead><tr>{columns.map((column) => <th className={column.className} key={column.label}>{column.label}</th>)}</tr></thead>
    <tbody>{rows.map((record, row) => <tr key={`${record._sourceFile}-${record['Campaign name']}-${row}`}>
      {columns.map((column) => <td className={column.className} key={column.label}>{column.value(record)}</td>)}
    </tr>)}</tbody>
  </table></div>
}

function MetricCard({ label, value, caption, icon: Icon, tone }: {
  label: string; value: string; caption: string; icon: LucideIcon; tone: string
}) {
  return <Card className="metric-card"><span className={`metric-icon ${tone}`}><Icon size={17} /></span>
    <span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-caption">{caption}</span>
  </Card>
}

function App() {
  const [page, setPage] = useState<PageId>('upload')
  const [records, setRecords] = useState<CampaignRecord[]>([])
  const [batch, setBatch] = useState<ProcessedBatch | null>(null)
  const [reports, setReports] = useState<SavedReport[]>([])
  const [activeReportId, setActiveReportId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [sender, setSender] = useState('all')
  const [status, setStatus] = useState('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [dropActive, setDropActive] = useState(false)
  const [sortKey, setSortKey] = useState<keyof CampaignRecord>('Sent')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')
  const inputRef = useRef<HTMLInputElement>(null)
  const workerRef = useRef<Worker | null>(null)

  const eligible = useMemo(() => records.filter((row) => row._status !== 'Rejected'), [records])
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return eligible.filter((row) => {
      if (term && !`${row['Campaign name'] ?? ''} ${row.Subject ?? ''}`.toLocaleLowerCase().includes(term)) return false
      if (sender !== 'all' && row['From email'] !== sender) return false
      if (status !== 'all' && row.Status !== status) return false
      const sentAt = row['Send at']?.slice(0, 10) ?? ''
      if ((fromDate || toDate) && !sentAt) return false
      if (fromDate && sentAt && sentAt < fromDate) return false
      if (toDate && sentAt && sentAt > toDate) return false
      return true
    })
  }, [eligible, search, sender, status, fromDate, toDate])
  const kpis = useMemo(() => calculateKpis(filtered), [filtered])
  const quality = useMemo(() => summarizeQuality(records, batch?.unusedColumns ?? []), [records, batch])
  const insights = useMemo(() => buildInsights(filtered), [filtered])
  const senders = useMemo(() => [...new Set(eligible.map((row) => row['From email']).filter((value): value is string => Boolean(value)))].sort(), [eligible])
  const sorted = useMemo(() => [...filtered].sort((a, b) => {
    const left = a[sortKey], right = b[sortKey]
    const comparison = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left ?? '').localeCompare(String(right ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    return sortDirection === 'asc' ? comparison : -comparison
  }), [filtered, sortKey, sortDirection])

  useEffect(() => {
    let active = true
    listSavedReports().then((items) => { if (active) setReports(items) }).catch((cause: unknown) => {
      console.error('Could not read local report history.', cause)
      if (active) setError('Local history is unavailable in this browser. You can still process and export reports.')
    })
    return () => { active = false; workerRef.current?.terminate() }
  }, [])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(id)
  }, [notice])

  const processFiles = useCallback((files: File[]) => {
    if (!files.length || busy) return
    setPage('upload'); setError(''); setNotice(''); setBusy(true); setBatch(null)
    workerRef.current?.terminate()
    const worker = new Worker(new URL('./workers/import.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<{ ok: boolean; batch?: ProcessedBatch; error?: string }>) => {
      setBusy(false); worker.terminate(); workerRef.current = null
      if (!event.data.ok || !event.data.batch) { setError(event.data.error ?? 'The selected reports could not be processed.'); return }
      setBatch(event.data.batch)
      setRecords(event.data.batch.records)
      setActiveReportId(null)
      if (event.data.batch.fileErrors.length) setNotice(`${event.data.batch.fileErrors.length} file(s) could not be read. Other files were processed.`)
    }
    worker.onerror = (event) => {
      console.error('Campaign import worker failed.', event)
      setBusy(false); setError(`Processing stopped unexpectedly: ${event.message || 'unknown worker error'}`)
      worker.terminate(); workerRef.current = null
    }
    worker.postMessage(files)
  }, [busy])

  function onChooseFiles(event: ChangeEvent<HTMLInputElement>) {
    processFiles(Array.from(event.target.files ?? []))
    event.target.value = ''
  }
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); setDropActive(false)
    processFiles(Array.from(event.dataTransfer.files))
  }

  async function saveCurrent() {
    if (!batch || !records.length) return
    setBusy(true); setError('')
    try {
      const report = await saveReport(batch.files.join(', '), batch.files, records, batch.summary,
        calculateKpis(records.filter((row) => row._status !== 'Rejected')))
      setReports((current) => [report, ...current]); setActiveReportId(report.id)
      setPage('dashboard'); setNotice('Report saved to this browser’s history.')
    } catch (cause) {
      console.error('Could not save report in IndexedDB.', cause)
      setError('The report was processed, but could not be saved to browser history. Export the report or check browser storage settings.')
    } finally { setBusy(false) }
  }

  async function openReport(report: SavedReport) {
    setBusy(true); setError('')
    try {
      const saved = await loadSavedReport(report.id)
      if (!saved) throw new Error('The saved report data is missing from this browser.')
      setRecords(saved); setBatch(null); setActiveReportId(report.id); setPage('dashboard')
      setSearch(''); setSender('all'); setStatus('all'); setFromDate(''); setToDate('')
      setNotice(`Opened ${report.name}.`)
    } catch (cause) {
      console.error('Could not open historical report.', cause)
      setError(cause instanceof Error ? cause.message : 'Could not open the saved report.')
    } finally { setBusy(false) }
  }

  function sortBy(key: keyof CampaignRecord) {
    if (sortKey === key) setSortDirection((value) => value === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDirection('desc') }
  }

  const current = pageInfo[page]
  const pageContent = () => {
    switch (page) {
      case 'dashboard': return <Dashboard records={filtered} allRecords={eligible} kpis={kpis} quality={quality} insights={insights}
        search={search} setSearch={setSearch} sender={sender} setSender={setSender} senders={senders}
        status={status} setStatus={setStatus} fromDate={fromDate} setFromDate={setFromDate} toDate={toDate} setToDate={setToDate}
        clearFilters={() => { setSearch(''); setSender('all'); setStatus('all'); setFromDate(''); setToDate('') }} />
      case 'upload': return <UploadPage focused={!records.length} busy={busy} batch={batch} records={records} dropActive={dropActive}
        setDropActive={setDropActive} onDrop={onDrop} onChoose={() => inputRef.current?.click()}
        onSave={saveCurrent} onTemplate={downloadTemplate} />
      case 'campaigns': return <CampaignsPage records={sorted} search={search} setSearch={setSearch} sortBy={sortBy} sortKey={sortKey} sortDirection={sortDirection} />
      case 'senders': return <SendersPage records={filtered} />
      case 'subjects': return <SubjectsPage records={filtered} />
      case 'execution': return <ExecutionPage records={filtered} />
      case 'quality': return <QualityPage records={records} quality={quality} />
      case 'anomalies': return <AnomaliesPage insights={insights} />
      case 'history': return <HistoryPage reports={reports} busy={busy} onOpen={openReport} />
      case 'exports': return <ExportsPage records={filtered} allRecords={records} quality={quality} hasRecords={records.length > 0} />
      case 'settings': return <SettingsPage />
    }
  }

  if (!records.length) {
    return <div className="preupload-shell">
      <header className="preupload-header">
        <div className="brand preupload-brand">
          <span className="brand-mark"><Activity size={20} /></span>
          <span className="brand-copy"><strong>MyEmail</strong><small>EMAIL PERFORMANCE</small></span>
        </div>
        <button className={`button button-small ${page === 'history' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setPage((currentPage) => currentPage === 'history' ? 'upload' : 'history')}>
          {page === 'history' ? <ArrowLeft size={15} /> : <History size={15} />}
          {page === 'history' ? 'Back to import' : 'History'}
        </button>
      </header>
      <main className="preupload-main">
        <div className="page-heading"><div><p>{pageInfo[page].subtitle}</p><h1>{pageInfo[page].title}</h1></div></div>
        {(error || notice) && <div className={`notice-banner ${error ? 'error' : 'success'}`} role={error ? 'alert' : 'status'}>
          {error ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}<span>{error || notice}</span>
          <button onClick={() => { setError(''); setNotice('') }} aria-label="Dismiss message"><X size={16} /></button>
        </div>}
        {pageContent()}
      </main>
      <input ref={inputRef} hidden type="file" accept=".csv,.xlsx,.xls" multiple onChange={onChooseFiles} />
    </div>
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark"><Activity size={20} /></span>
        <span className="brand-copy"><strong>MyEmail</strong><small>EMAIL PERFORMANCE</small></span>
      </div>
      <div className="workspace-label"><span className="workspace-dot" /> MY WORKSPACE</div>
      <nav className="navigation" aria-label="Main navigation">
        {groups.map((group) => <div className="nav-group" key={group.title}>
          <p className="nav-group-title">{group.title}</p>
          {group.items.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} disabled={!records.length && id !== 'history'} title={!records.length && id !== 'history' ? 'Import a report to unlock' : undefined} onClick={() => setPage(id)}>
            <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
            {id === 'anomalies' && insights.length > 0 && <span className="nav-count">{insights.length}</span>}
          </button>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="privacy-card"><LockKeyhole size={16} /><div><strong>Private by design</strong><span>Files stay in this browser.</span></div></div>
        <div className="profile-row"><div className="profile-avatar">ME</div><div><strong>Local workspace</strong><span>Personal account</span></div><Settings size={16} /></div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="breadcrumb"><span>MYEMAIL</span><i>/</i><strong>{current.title}</strong></div>
        <div className="topbar-actions">
          {records.length > 0 && <span className="local-status"><i /> Saved locally</span>}
          {page !== 'upload' && <button className="button button-primary button-small" onClick={() => setPage('upload')}><Upload size={15} /> Import reports</button>}
          <input ref={inputRef} hidden type="file" accept=".csv,.xlsx,.xls" multiple onChange={onChooseFiles} />
        </div>
      </header>
      <div className="page-scroll">
        <div className="page-heading"><div><p>{current.subtitle}</p><h1>{current.title}</h1></div>
          {records.length > 0 && <div className="report-context"><span><FileSpreadsheet size={16} /></span><div><strong>{batch?.files.join(', ') ?? reports.find((item) => item.id === activeReportId)?.name ?? 'Campaign report'}</strong><small>{number(eligible.length)} usable records</small></div></div>}
        </div>
        {(error || notice) && <div className={`notice-banner ${error ? 'error' : 'success'}`} role={error ? 'alert' : 'status'}>
          {error ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}<span>{error || notice}</span>
          <button onClick={() => { setError(''); setNotice('') }} aria-label="Dismiss message"><X size={16} /></button>
        </div>}
        {pageContent()}
      </div>
    </main>
  </div>
}

function Dashboard(props: {
  records: CampaignRecord[]; allRecords: CampaignRecord[]; kpis: CampaignKpis
  quality: QualitySummary; insights: CampaignInsight[]; search: string; setSearch: (value: string) => void
  sender: string; setSender: (value: string) => void; senders: string[]; status: string; setStatus: (value: string) => void
  fromDate: string; setFromDate: (value: string) => void; toDate: string; setToDate: (value: string) => void
  clearFilters: () => void
}) {
  const { records, allRecords, kpis, quality, insights } = props
  const trend = useMemo(() => {
    const days = new Map<string, { sent: number; delivered: number }>()
    records.forEach((row) => {
      if (!row['Send at']) return
      const key = row['Send at'].slice(0, 10)
      const item = days.get(key) ?? { sent: 0, delivered: 0 }
      item.sent += row.Sent ?? 0; item.delivered += row.Delivered ?? 0; days.set(key, item)
    })
    return [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-30).map(([date, value]) => ({
      date: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`)),
      ...value,
    }))
  }, [records])
  const top = useMemo(() => [...records].sort((a, b) => (b.Clicks ?? 0) - (a.Clicks ?? 0)).slice(0, 5), [records])
  const columns: Column[] = [
    { label: 'Campaign', value: (row) => <strong className="table-primary">{row['Campaign name'] ?? 'Unnamed campaign'}</strong> },
    { label: 'Sender', value: (row) => row['From email'] ?? '—' },
    { label: 'Sent', value: (row) => number(row.Sent ?? 0), className: 'numeric-cell' },
    { label: 'Delivered', value: (row) => number(row.Delivered ?? 0), className: 'numeric-cell' },
    { label: 'Delivery', value: (row) => rate(safeRatio(row.Delivered, row.Sent)), className: 'numeric-cell' },
    { label: 'Opens', value: (row) => number(row.Opens ?? 0), className: 'numeric-cell' },
    { label: 'Clicks', value: (row) => number(row.Clicks ?? 0), className: 'numeric-cell' },
    { label: 'CTR', value: (row) => rate(safeRatio(row.Clicks, row.Delivered)), className: 'numeric-cell' },
    { label: 'Quality', value: (row) => <StatusBadge status={row._status} /> },
  ]

  if (!props.allRecords.length) return <Card className="welcome-panel">
    <div className="welcome-copy"><span className="welcome-icon"><Mail size={24} /></span><p className="eyebrow">YOUR CAMPAIGN WORKSPACE</p>
      <h2>Understand your campaign reports at a glance.</h2>
      <p>Import a CSV or Excel report to review delivery, engagement, sender, and subject-line performance in one clear view.</p>
      <div className="privacy-line"><LockKeyhole size={14} /> Files are processed in your browser and are not uploaded.</div>
    </div>
    <div className="welcome-art" aria-hidden="true"><div className="art-card art-back" /><div className="art-card art-front"><div className="art-bars"><i /><i /><i /><i /><i /><i /><i /></div><div className="art-mini-values"><i /><i /><i /></div></div></div>
  </Card>

  const hasFilters = props.search || props.sender !== 'all' || props.status !== 'all' || props.fromDate || props.toDate
  return <div className="dashboard-content">
    <div className="filter-toolbar">
      <label className="search-field"><Search size={16} /><input value={props.search} onChange={(event) => props.setSearch(event.target.value)} placeholder="Search campaigns or subjects" />{props.search && <button aria-label="Clear search" onClick={() => props.setSearch('')}><X size={14} /></button>}</label>
      <select value={props.sender} onChange={(event) => props.setSender(event.target.value)} aria-label="Filter sender"><option value="all">All senders</option>{props.senders.map((value) => <option key={value}>{value}</option>)}</select>
      <select value={props.status} onChange={(event) => props.setStatus(event.target.value)} aria-label="Filter status"><option value="all">All statuses</option>{[...new Set(allRecords.map((row) => row.Status).filter((value): value is string => Boolean(value)))].sort().map((value) => <option key={value}>{value}</option>)}</select>
      <label className="date-filter"><CalendarDays size={15} /><input type="date" value={props.fromDate} onChange={(event) => props.setFromDate(event.target.value)} aria-label="From date" /></label><span className="date-to">to</span>
      <label className="date-filter"><input type="date" value={props.toDate} onChange={(event) => props.setToDate(event.target.value)} aria-label="To date" /></label>
      {hasFilters && <button className="text-button" onClick={props.clearFilters}>Clear filters</button>}
    </div>
    <div className="metric-grid">
      <MetricCard label="Campaigns" value={number(kpis.campaigns)} caption="In current view" icon={Mail} tone="blue" />
      <MetricCard label="Sent" value={number(kpis.sent)} caption={`${number(kpis.recipients)} recipients`} icon={ArrowDownToLine} tone="indigo" />
      <MetricCard label="Delivered" value={number(kpis.delivered)} caption={`${number(kpis.deliveryGap)} delivery gap`} icon={CheckCircle2} tone="green" />
      <MetricCard label="Delivery rate" value={rate(kpis.deliveryRate)} caption="Delivered ÷ sent" icon={Activity} tone="green" />
      <MetricCard label="Open rate" value={rate(kpis.openRate)} caption="Source-reported opens" icon={Mail} tone="blue" />
      <MetricCard label="Click-through rate" value={rate(kpis.ctr)} caption="Clicks ÷ delivered" icon={ArrowRight} tone="indigo" />
      <MetricCard label="Bounce rate" value={rate(kpis.bounceRate)} caption="Bounces ÷ sent" icon={AlertTriangle} tone="amber" />
      <MetricCard label="Unsubscribe rate" value={rate(kpis.unsubscribeRate)} caption="Unsubs ÷ delivered" icon={XCircle} tone="rose" />
    </div>
    <Suspense fallback={<div className="chart-grid"><Card className="chart-panel"><div className="chart-empty">Loading charts…</div></Card></div>}>
      <DashboardCharts trend={trend} top={top} />
    </Suspense>
    {insights.length > 0 && <Card className="insight-strip"><span className="insight-symbol"><AlertTriangle size={17} /></span><div><strong>{insights.length} item{insights.length === 1 ? '' : 's'} to review</strong><p>{insights[0].campaign}: {insights[0].metric} is {insights[0].actual}. Check context before drawing conclusions.</p></div></Card>}
    <Card className="table-card"><SectionTitle title="Recent campaigns" detail={`${number(records.length)} campaigns · rates are calculated using combined counts`} />
      <DataTable rows={[...records].sort((a, b) => (b.Sent ?? 0) - (a.Sent ?? 0)).slice(0, 6)} columns={columns} />
      <p className="chart-footnote">Source-reported opens may include automated activity. No unique-human interpretation is assumed.</p>
    </Card>
    <div className="quality-inline"><span><Check size={14} /> {quality.valid} valid</span><span><AlertTriangle size={14} /> {quality.warnings} warnings</span><span><XCircle size={14} /> {quality.rejected} rejected</span><small>Consider sample size when comparing rates.</small></div>
  </div>
}

function UploadPage(props: {
  focused: boolean
  busy: boolean; batch: ProcessedBatch | null; records: CampaignRecord[]; dropActive: boolean
  setDropActive: (value: boolean) => void; onDrop: (event: DragEvent<HTMLDivElement>) => void
  onChoose: () => void; onSave: () => void; onTemplate: () => void
}) {
  const preview: Column[] = [
    { label: 'Campaign', value: (row) => row['Campaign name'] ?? '—' },
    { label: 'Sender', value: (row) => row['From email'] ?? '—' },
    { label: 'Subject', value: (row) => row.Subject ?? '—' },
    { label: 'Sent', value: (row) => number(row.Sent ?? 0), className: 'numeric-cell' },
    { label: 'Delivered', value: (row) => number(row.Delivered ?? 0), className: 'numeric-cell' },
    { label: 'Opens', value: (row) => number(row.Opens ?? 0), className: 'numeric-cell' },
    { label: 'Clicks', value: (row) => number(row.Clicks ?? 0), className: 'numeric-cell' },
    { label: 'Quality', value: (row) => <StatusBadge status={row._status} /> },
  ]
  return <div className="content-stack">
    <div className={`drop-zone ${props.dropActive ? 'drag-active' : ''}`} onDragEnter={(event) => { event.preventDefault(); props.setDropActive(true) }}
      onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) props.setDropActive(false) }} onDrop={props.onDrop}>
      <div className="drop-icon">{props.busy ? <LoaderCircle className="spin" size={25} /> : <Upload size={25} />}</div>
      <h2>{props.busy ? 'Reading your report…' : 'Drop your reports here'}</h2>
      <p>{props.busy ? 'Large files are processed in a background worker.' : 'CSV, XLS, and XLSX files · up to 100,000+ rows'}</p>
      <button className="button button-primary" disabled={props.busy} onClick={props.onChoose}><Upload size={16} /> Choose files</button>
      <span className="drop-privacy"><LockKeyhole size={13} /> File contents are read locally in your browser.</span>
    </div>
    {!props.focused && <>
      <div className="upload-support-row">
        <Card className="upload-info-card"><span className="info-icon blue"><FileSpreadsheet size={18} /></span><div><strong>Keep the original report</strong><p>We use the campaign fields we recognize and leave unrelated columns out of the analysis.</p></div></Card>
        <Card className="upload-info-card"><span className="info-icon green"><ShieldCheck size={18} /></span><div><strong>Check before importing</strong><p>Warnings and rejected rows are visible before you save a report to browser history.</p></div></Card>
      </div>
      <div className="template-row"><span>Need the expected column names?</span><button className="text-button" onClick={props.onTemplate}><ArrowDownToLine size={15} /> Download a template</button></div>
    </>}
    {props.batch && <>
      <Card className="batch-summary-card">
        <div className="batch-summary-heading"><div><CheckCircle2 size={20} /><div><h2>Report ready to review</h2><p>{props.batch.files.join(' · ')}</p></div></div><StatusBadge status={props.batch.summary.rejected ? 'Warning' : 'Valid'} /></div>
        <QualityPills summary={props.batch.summary} />
        {props.batch.missingHeaders.length > 0 && <div className="inline-warning"><AlertTriangle size={16} /> Required headers missing: {props.batch.missingHeaders.join(', ')}. Affected rows are marked.</div>}
        {props.batch.fileErrors.length > 0 && <div className="inline-warning"><AlertTriangle size={16} /> Files skipped: {props.batch.fileErrors.join(' · ')}</div>}
        <div className="batch-actions"><button className="button button-primary" onClick={props.onSave} disabled={props.busy || props.batch.summary.valid + props.batch.summary.warnings === 0}><Database size={16} /> Save to history</button><small>Rejected rows are retained for review and excluded from metrics.</small></div>
      </Card>
      <Card className="table-card"><SectionTitle title="Import preview" detail={`Showing ${Math.min(props.records.length, 100)} of ${number(props.records.length)} rows`} /><DataTable rows={props.records.slice(0, 100)} columns={preview} /></Card>
    </>}
  </div>
}

function QualityPills({ summary }: { summary: QualitySummary }) {
  return <div className="quality-summary-grid">
    <SummaryPill label="Records" value={summary.total} /><SummaryPill label="Valid" value={summary.valid} tone="green" />
    <SummaryPill label="Warnings" value={summary.warnings} tone="amber" /><SummaryPill label="Rejected" value={summary.rejected} tone="rose" />
    <SummaryPill label="Duplicates" value={summary.duplicates} /><SummaryPill label="Unused columns" value={summary.unusedColumns} />
  </div>
}

function CampaignsPage(props: {
  records: CampaignRecord[]; search: string; setSearch: (value: string) => void
  sortBy: (key: keyof CampaignRecord) => void; sortKey: keyof CampaignRecord
  sortDirection: 'asc' | 'desc'
}) {
  if (!props.records.length) return <Card><EmptyState icon={Mail} title="No campaigns to compare" detail="Import a report to see campaign-level performance." /></Card>
  const headers: [keyof CampaignRecord, string][] = [
    ['Campaign name', 'Campaign'], ['From email', 'Sender'], ['Subject', 'Subject'],
    ['Sent', 'Sent'], ['Delivered', 'Delivered'], ['Opens', 'Opens'], ['Clicks', 'Clicks'],
    ['Bounces', 'Bounces'], ['Unsubs', 'Unsubs'],
  ]
  return <Card className="table-card full-table-card"><div className="table-toolbar"><div><strong>{number(props.records.length)} campaigns</strong><span>Choose a heading to sort. Small sends can make rates less stable.</span></div><label className="search-field compact-search"><Search size={15} /><input value={props.search} onChange={(event) => props.setSearch(event.target.value)} placeholder="Find a campaign" /></label></div>
    <div className="table-scroll"><table className="data-table sortable-table"><thead><tr>{headers.map(([key, title]) => <th key={title} className={['Sent', 'Delivered', 'Opens', 'Clicks', 'Bounces', 'Unsubs'].includes(key) ? 'numeric-cell' : ''}><button onClick={() => props.sortBy(key)}>{title}{props.sortKey === key ? props.sortDirection === 'asc' ? ' ↑' : ' ↓' : ''}</button></th>)}<th>Delivery</th><th>Open rate</th><th>CTR</th><th>Status</th></tr></thead>
      <tbody>{props.records.map((row, index) => <tr key={`${row._sourceFile}-${index}`}>
        <td><strong className="table-primary">{row['Campaign name'] ?? 'Unnamed'}</strong><small className="table-subline">{row._sourceFile}</small></td><td>{row['From email'] ?? '—'}</td><td className="subject-cell">{row.Subject ?? '—'}</td>
        <td className="numeric-cell">{number(row.Sent ?? 0)}</td><td className="numeric-cell">{number(row.Delivered ?? 0)}</td><td className="numeric-cell">{number(row.Opens ?? 0)}</td><td className="numeric-cell">{number(row.Clicks ?? 0)}</td><td className="numeric-cell">{number(row.Bounces ?? 0)}</td><td className="numeric-cell">{number(row.Unsubs ?? 0)}</td>
        <td>{rate(safeRatio(row.Delivered, row.Sent))}</td><td>{rate(safeRatio(row.Opens, row.Delivered))}</td><td>{rate(safeRatio(row.Clicks, row.Delivered))}</td><td><StatusBadge status={row._status} /></td>
      </tr>)}</tbody></table></div>
  </Card>
}

function aggregate(records: CampaignRecord[], keyOf: (record: CampaignRecord) => string) {
  const groups = new Map<string, CampaignRecord[]>()
  records.forEach((row) => {
    const key = keyOf(row)
    groups.set(key, [...(groups.get(key) ?? []), row])
  })
  return [...groups].map(([key, rows]) => ({ key, rows, kpis: calculateKpis(rows) }))
}

function SendersPage({ records }: { records: CampaignRecord[] }) {
  const senders = useMemo(() => aggregate(records, (row) => row['From email'] ?? '(missing sender)').sort((a, b) => b.kpis.ctr - a.kpis.ctr), [records])
  if (!senders.length) return <EmptyState icon={Users} title="No sender data" detail="Import a report with sender addresses to compare performance." />
  return <div className="content-stack"><Card className="table-card"><SectionTitle title="Sender performance" detail="Rates use each sender’s total counts. Results are descriptive, not causal." />
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Sender</th><th>Domain</th><th className="numeric-cell">Campaigns</th><th className="numeric-cell">Sent</th><th className="numeric-cell">Delivery</th><th className="numeric-cell">Open</th><th className="numeric-cell">CTR</th><th className="numeric-cell">Bounce</th><th className="numeric-cell">Unsubscribe</th></tr></thead><tbody>
      {senders.map(({ key, kpis }) => <tr key={key}><td><strong className="table-primary">{key}</strong></td><td>{domainOf(key)}</td><td className="numeric-cell">{number(kpis.campaigns)}</td><td className="numeric-cell">{number(kpis.sent)}</td><td className="numeric-cell">{rate(kpis.deliveryRate)}</td><td className="numeric-cell">{rate(kpis.openRate)}</td><td className="numeric-cell">{rate(kpis.ctr)}</td><td className="numeric-cell">{rate(kpis.bounceRate)}</td><td className="numeric-cell">{rate(kpis.unsubscribeRate)}</td></tr>)}
    </tbody></table></div></Card><p className="small-disclaimer">Differences can reflect audience, campaign, or timing. They do not prove the sender caused an outcome.</p></div>
}

function SubjectsPage({ records }: { records: CampaignRecord[] }) {
  const subjects = useMemo(() => aggregate(records, (row) => row.Subject ?? '(missing subject)').sort((a, b) => b.kpis.ctr - a.kpis.ctr), [records])
  if (!subjects.length) return <EmptyState icon={Type} title="No subject-line data" detail="Import a report with subject lines to compare reported outcomes." />
  return <div className="content-stack"><Card className="table-card"><SectionTitle title="Subject line results" detail="These comparisons are observational. Controlled tests are needed to measure subject-line effects." />
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Subject</th><th className="numeric-cell">Length</th><th className="numeric-cell">Campaigns</th><th className="numeric-cell">Sent</th><th className="numeric-cell">Open rate</th><th className="numeric-cell">CTR</th><th className="numeric-cell">Unsubscribe</th></tr></thead><tbody>
      {subjects.map(({ key, kpis }) => <tr key={key}><td className="subject-cell"><strong className="table-primary">{key}</strong></td><td className="numeric-cell">{key.length}</td><td className="numeric-cell">{number(kpis.campaigns)}</td><td className="numeric-cell">{number(kpis.sent)}</td><td className="numeric-cell">{rate(kpis.openRate)}</td><td className="numeric-cell">{rate(kpis.ctr)}</td><td className="numeric-cell">{rate(kpis.unsubscribeRate)}</td></tr>)}
    </tbody></table></div></Card><div className="note-card"><Mail size={16} /><p>Open counts can include automated privacy and security activity. Treat open rate as a source-reported signal rather than a count of people.</p></div></div>
}

function ExecutionPage({ records }: { records: CampaignRecord[] }) {
  if (!records.length) return <EmptyState icon={Clock3} title="No execution data" detail="Import campaign reports to review timing and send duration." />
  const failed = records.filter((row) => /fail|error|cancel/i.test(row.Status ?? '')).length
  const missing = records.filter((row) => !row['Started at'] || !row['Finished at']).length
  return <div className="content-stack"><div className="mini-summary-grid"><SummaryPill label="Campaigns" value={records.length} /><SummaryPill label="Missing timestamps" value={missing} tone={missing ? 'amber' : 'green'} /><SummaryPill label="Failed / stopped" value={failed} tone="rose" /></div>
    <Card className="table-card"><SectionTitle title="Execution details" detail="Durations are based on the provided start and finish timestamps." />
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Campaign</th><th>Status</th><th>Scheduled</th><th>Started</th><th>Finished</th><th>Duration</th><th className="numeric-cell">Throughput</th></tr></thead><tbody>{records.map((row, index) => {
        const seconds = row['Started at'] && row['Finished at'] ? (new Date(row['Finished at']).getTime() - new Date(row['Started at']).getTime()) / 1000 : 0
        const duration = seconds < 0 ? 'Check timestamps' : seconds < 60 ? `${Math.round(seconds)} sec` : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} hr`
        return <tr key={`${row._sourceFile}-${index}`}><td><strong className="table-primary">{row['Campaign name'] ?? 'Unnamed'}</strong></td><td><StatusBadge status={row.Status ?? 'Unknown'} /></td><td>{dateLabel(row['Send at'])}</td><td>{dateLabel(row['Started at'])}</td><td>{dateLabel(row['Finished at'])}</td><td>{seconds ? duration : '—'}</td><td className="numeric-cell">{seconds > 0 ? `${((row.Sent ?? 0) / seconds).toFixed(1)} / sec` : '—'}</td></tr>
      })}</tbody></table></div>
    </Card>
  </div>
}

function QualityPage({ records, quality }: { records: CampaignRecord[]; quality: QualitySummary }) {
  const rejected = records.filter((row) => row._status === 'Rejected')
  const warnings = records.filter((row) => row._status === 'Warning')
  const columns: Column[] = [
    { label: 'Campaign', value: (row) => <strong className="table-primary">{row['Campaign name'] ?? 'Unnamed'}</strong> },
    { label: 'Source file', value: (row) => row._sourceFile },
    { label: 'Quality', value: (row) => <StatusBadge status={row._status} /> },
    { label: 'Reason', value: (row) => <span className="reason-text">{row._reasons}</span> },
  ]
  return <div className="content-stack"><div className="quality-summary-grid">
    <SummaryPill label="Total records" value={quality.total} /><SummaryPill label="Valid" value={quality.valid} tone="green" /><SummaryPill label="Warnings" value={quality.warnings} tone="amber" /><SummaryPill label="Rejected" value={quality.rejected} tone="rose" />
    <SummaryPill label="Duplicates" value={quality.duplicates} /><SummaryPill label="Missing values" value={quality.missingValues} /><SummaryPill label="Invalid values" value={quality.invalidValues} /><SummaryPill label="Unused columns" value={quality.unusedColumns} />
  </div><Card className="table-card"><SectionTitle title={`Rejected records · ${rejected.length}`} detail="Preserved for review and excluded from performance totals." /><DataTable rows={rejected} columns={columns} emptyTitle="No rejected records" emptyDetail="Rows that fail required checks appear here with their reasons." /></Card>
  <Card className="table-card"><SectionTitle title={`Warnings · ${warnings.length}`} detail="Warnings indicate duplicate rows or incomplete optional details; they are not discarded." /><DataTable rows={warnings.slice(0, 500)} columns={columns} emptyTitle="No warnings" emptyDetail="All records have complete optional metadata." /></Card></div>
}

function AnomaliesPage({ insights }: { insights: CampaignInsight[] }) {
  if (!insights.length) return <Card><EmptyState icon={CheckCircle2} title="No items crossed the review thresholds" detail={`Checks include campaigns with at least ${MINIMUM_SENT} sends: bounce rate ≥ 5%, delivery rate < 85%, unsubscribe rate ≥ 1%, CTR < 1%, and opens ≥ 80%. These are screening thresholds, not statistical proof.`} /></Card>
  return <div className="content-stack"><div className="threshold-note"><AlertTriangle size={16} /><p>Thresholds are prompts to review the campaign and its source data, not proof that something is wrong.</p></div>
    <Card className="table-card"><SectionTitle title={`${insights.length} items to review`} detail={`Campaigns with fewer than ${MINIMUM_SENT} sends are omitted.`} /><div className="table-scroll"><table className="data-table"><thead><tr><th>Campaign</th><th>Metric</th><th>Observed</th><th>Level</th><th>Why flagged</th><th>Suggested check</th></tr></thead><tbody>{insights.map((item, index) => <tr key={`${item.campaign}-${item.metric}-${index}`}><td><strong className="table-primary">{item.campaign}</strong></td><td>{item.metric}</td><td><strong>{item.actual}</strong></td><td><StatusBadge status={item.level} /></td><td className="reason-text">{item.explanation}</td><td className="reason-text">{item.action}</td></tr>)}</tbody></table></div></Card>
  </div>
}

function HistoryPage({ reports, busy, onOpen }: { reports: SavedReport[]; busy: boolean; onOpen: (report: SavedReport) => void }) {
  if (!reports.length) return <Card><EmptyState icon={History} title="No saved reports yet" detail="Save an imported report to this browser’s history to return to it later." /></Card>
  return <Card className="history-card"><SectionTitle title="Saved in this browser" detail="History is local to this browser and does not sync across devices." /><div className="history-list">{reports.map((report) => <div className="history-item" key={report.id}>
    <span className="history-file-icon"><FileSpreadsheet size={18} /></span><div className="history-main"><strong>{report.name}</strong><span>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(report.createdAt))} · {number(report.summary.total)} records</span><small>{report.files.join(' · ')}</small></div>
    <div className="history-kpis"><strong>{number(report.kpis.sent)}</strong><span>sent</span></div><div className="history-kpis"><strong>{rate(report.kpis.deliveryRate)}</strong><span>delivery</span></div><button className="button button-secondary button-small" disabled={busy} onClick={() => onOpen(report)}>Open report <ArrowRight size={14} /></button>
  </div>)}</div></Card>
}

function ExportsPage({ records, allRecords, quality, hasRecords }: {
  records: CampaignRecord[]
  allRecords: CampaignRecord[]
  quality: QualitySummary
  hasRecords: boolean
}) {
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState('')
  const options = [
    { title: 'Clean campaign data', detail: 'CSV with approved report fields, validation status, and notes.', downloadLabel: 'Download CSV', icon: FileSpreadsheet, run: () => exportCsv(records) },
    { title: 'Campaign workbook', detail: 'Excel overview, campaign records, and rejected rows.', downloadLabel: 'Download Excel', icon: FileDown, run: () => exportExcel(records, quality, allRecords) },
    { title: 'Management report', detail: 'Printable PDF summary with campaign results and quality details.', downloadLabel: 'Download PDF', icon: FileDown, run: () => exportPdf(records, quality) },
  ]
  async function runExport(title: string, action: () => void | Promise<void>) {
    setError(''); setExporting(title)
    try { await action() } catch (cause) {
      console.error(`Could not export ${title}.`, cause)
      setError(cause instanceof Error ? cause.message : 'The report could not be exported.')
    } finally { setExporting('') }
  }
  return <div className="content-stack">{!hasRecords ? <Card><EmptyState icon={FileDown} title="No report to export" detail="Import a report before creating downloads." /></Card> : <>
    <div className="export-context"><CheckCircle2 size={17} /><span>Ready to export <strong>{number(records.length)} records</strong>. Downloads are created on this device.</span></div>
    {error && <div className="inline-warning"><AlertTriangle size={16} />{error}</div>}
    {options.map(({ title, detail, downloadLabel, icon: Icon, run }) => <Card className="export-option" key={title}><span className="export-file-icon"><Icon size={20} /></span><div className="export-option-copy"><strong>{title}</strong><span>{detail}</span></div><button className="button button-secondary button-small" disabled={!records.length || Boolean(exporting)} onClick={() => void runExport(title, run)}>{exporting === title ? <LoaderCircle className="spin" size={15} /> : <ArrowDownToLine size={15} />}{exporting === title ? 'Preparing' : downloadLabel}</button></Card>)}
    <p className="small-disclaimer">PDF includes up to 500 campaign rows. Excel and CSV include all selected records.</p>
  </>}</div>
}

function SettingsPage() {
  const settings = [
    { icon: LockKeyhole, title: 'Files stay in your browser', text: 'Campaign files are processed on your device. They are not sent to Vercel or an application server. Saved history lives in this browser’s IndexedDB storage.' },
    { icon: Database, title: 'Local report history', text: 'Saved reports are available only in the browser and device where they were imported. Clearing browser data removes history. Export important reports for safekeeping.' },
    { icon: Activity, title: 'Metric interpretation', text: 'Opens and clicks are retained as reported by the source. They are not assumed to be unique human actions. Delivery does not indicate inbox placement.' },
    { icon: AlertTriangle, title: 'Performance comparisons', text: 'Sender and subject comparisons are descriptive. They do not prove that a sender, subject, or send time caused a result.' },
  ]
  return <div className="content-stack">{settings.map(({ icon: Icon, title, text }) => <Card className="settings-card" key={title}><span className="settings-icon"><Icon size={19} /></span><div><h2>{title}</h2><p>{text}</p></div></Card>)}</div>
}

export default App
