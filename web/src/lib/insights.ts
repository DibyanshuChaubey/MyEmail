import type { CampaignRecord } from '../types'

export interface CampaignInsight {
  campaign: string
  metric: string
  actual: string
  level: 'Review' | 'Watch'
  explanation: string
  action: string
}

const MINIMUM_SENT = 100

export function buildInsights(records: CampaignRecord[]): CampaignInsight[] {
  const findings: CampaignInsight[] = []
  for (const record of records) {
    if (record._status === 'Rejected') continue
    const campaign = record['Campaign name'] ?? 'Unnamed campaign'
    const sent = record.Sent ?? 0
    const delivered = record.Delivered ?? 0
    if (sent < MINIMUM_SENT) continue

    const bounceRate = sent ? ((record.Bounces ?? 0) / sent) * 100 : 0
    const deliveryRate = sent ? (delivered / sent) * 100 : 0
    const openRate = delivered ? ((record.Opens ?? 0) / delivered) * 100 : 0
    const clickRate = delivered ? ((record.Clicks ?? 0) / delivered) * 100 : 0
    const unsubscribeRate = delivered ? ((record.Unsubs ?? 0) / delivered) * 100 : 0

    if (bounceRate >= 5) {
      findings.push({
        campaign,
        metric: 'Bounce rate',
        actual: `${bounceRate.toFixed(2)}%`,
        level: 'Review',
        explanation: 'At least 5% of sent messages were reported as bounced.',
        action: 'Check list quality and investigate the bounce categories.',
      })
    }
    if (deliveryRate < 85) {
      findings.push({
        campaign,
        metric: 'Delivery rate',
        actual: `${deliveryRate.toFixed(2)}%`,
        level: 'Review',
        explanation: 'Fewer than 85% of sent messages were reported as delivered.',
        action: 'Review bounce details and sending configuration. Delivery does not measure inbox placement.',
      })
    }
    if (unsubscribeRate >= 1) {
      findings.push({
        campaign,
        metric: 'Unsubscribe rate',
        actual: `${unsubscribeRate.toFixed(2)}%`,
        level: 'Review',
        explanation: 'At least 1% of delivered messages were reported as unsubscribed.',
        action: 'Review audience expectations, targeting, and message frequency.',
      })
    }
    if (clickRate < 1) {
      findings.push({
        campaign,
        metric: 'Click-through rate',
        actual: `${clickRate.toFixed(2)}%`,
        level: 'Watch',
        explanation: 'Fewer than 1% of delivered messages were reported as clicked.',
        action: 'Review the message relevance and the visibility of its main action.',
      })
    }
    if (openRate >= 80) {
      findings.push({
        campaign,
        metric: 'Open rate',
        actual: `${openRate.toFixed(2)}%`,
        level: 'Watch',
        explanation: 'This open rate is unusually high and may include automated activity.',
        action: 'Check how the source counts opens before interpreting this as human engagement.',
      })
    }
  }
  return findings
}

export { MINIMUM_SENT }

