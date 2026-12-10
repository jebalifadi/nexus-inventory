import type { Money } from '../api'
import { formatMoney } from '../catalog'
import { useT } from '../i18n/context'

export type Tone = 'up-good' | 'up-bad' | 'neutral'

type ChangeProps = {
  now: number
  before: number
  tone: Tone
  /** The previous value as text, for the tooltip and screen readers. */
  previous: string
  /** percent: the change relative to before; points: the plain difference, for figures that are percentages already. */
  mode?: 'percent' | 'points'
}

/** "▲ +12% vs previous period", green when the change is good for the business, red when bad. */
export function Change({ now, before, tone, previous, mode = 'percent' }: ChangeProps) {
  const t = useT()
  const change = now - before
  const mood = change === 0 || tone === 'neutral' ? 'neutral' : (change > 0) === (tone === 'up-good') ? 'good' : 'bad'
  const arrow = change > 0 ? '▲' : change < 0 ? '▼' : '='
  let amount: string
  if (mode === 'points') {
    amount = t('ana.points', { n: Math.round(Math.abs(change) * 10) / 10 })
  } else {
    const percent = before !== 0 ? Math.round((change / Math.abs(before)) * 1000) / 10 : null
    amount = percent !== null ? `${Math.abs(percent)}%` : change === 0 ? '0%' : t('dash.newVsPrev')
  }
  return (
    <span className={`delta ${mood}`} title={t('dash.prevWas', { value: previous })}>
      <span aria-hidden="true">{arrow}</span>
      <span>
        {change < 0 ? '−' : change > 0 ? '+' : ''}
        {amount}
      </span>
      <span className="muted">{t('dash.vsPrev')}</span>
      <span className="sr-only">{t('dash.prevWas', { value: previous })}</span>
    </span>
  )
}

/** The same for a sum of money. */
export function Delta({ now, before, tone }: { now: Money; before: Money; tone: Tone }) {
  return <Change now={Number(now.amount)} before={Number(before.amount)} tone={tone} previous={formatMoney(before)} />
}
