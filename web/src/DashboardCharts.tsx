import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CampaignRecord } from './types'

type TrendPoint = { date: string; sent: number; delivered: number }

function SectionTitle({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="section-title-row">
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
    </div>
  )
}

function number(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value)
}

export default function DashboardCharts({
  trend,
  top,
}: {
  trend: TrendPoint[]
  top: CampaignRecord[]
}) {
  const maxClicks = Math.max(1, ...top.map((record) => record.Clicks ?? 0))

  return (
    <div className="chart-grid">
      <section className="surface-card chart-panel">
        <SectionTitle title="Sending activity" detail="Sent and delivered by reporting date" />
        {trend.length ? (
          <div className="chart-area">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 10, right: 12, bottom: 0, left: -12 }}>
                <defs>
                  <linearGradient id="sentFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4479F5" stopOpacity={0.19} />
                    <stop offset="95%" stopColor="#4479F5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#ECEEF3" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#8C92A1', fontSize: 11 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#8C92A1', fontSize: 11 }}
                  tickFormatter={(value: number) => number(value)}
                />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #E8EBF1' }}
                  formatter={(value) => number(Number(value))}
                />
                <Area
                  type="monotone"
                  dataKey="sent"
                  name="Sent"
                  stroke="#4479F5"
                  strokeWidth={2.5}
                  fill="url(#sentFill)"
                />
                <Area
                  type="monotone"
                  dataKey="delivered"
                  name="Delivered"
                  stroke="#31A77D"
                  strokeWidth={2}
                  fill="transparent"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="chart-empty">Add send dates to your report to see a daily trend.</div>
        )}
        <div className="chart-legend">
          <span><i className="legend-blue" /> Sent</span>
          <span><i className="legend-green" /> Delivered</span>
          <small>Delivery is not inbox placement.</small>
        </div>
      </section>
      <section className="surface-card chart-panel">
        <SectionTitle title="Top campaigns" detail="Ranked by source-reported clicks" />
        {top.length ? (
          <div className="ranking-list">
            {top.map((record, index) => (
              <div className="ranking-item" key={`${record._sourceFile}-${index}`}>
                <span className="rank-number">{String(index + 1).padStart(2, '0')}</span>
                <div className="ranking-main">
                  <div className="ranking-label">
                    <strong>{record['Campaign name'] ?? 'Unnamed campaign'}</strong>
                    <span>{number(record.Clicks ?? 0)} clicks</span>
                  </div>
                  <div className="ranking-track">
                    <i style={{ width: `${((record.Clicks ?? 0) / maxClicks) * 100}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="chart-empty">No click data is available for this view.</div>
        )}
      </section>
    </div>
  )
}
